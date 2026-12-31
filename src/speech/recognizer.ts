import type { InferenceSession, Tensor, TypedTensor } from 'onnxruntime-web/wasm';

/** A modell 80 ms-onként ad egy lépést. */
const FRAME = 0.08;
/** Egy lépésnél legfeljebb ennyi betűcsoport jöhet, különben elakadhatna. */
const MAX_PER_FRAME = 10;
export const SPEECH_RATE = 16_000;

export interface Token {
  text: string;
  /** Másodperc a hang elejétől. */
  from: number;
  to: number;
  /** Mennyire volt biztos benne a modell, 0–1. */
  sure: number;
}

export interface Word {
  text: string;
  from: number;
  to: number;
  sure: number;
}

type Runtime = {
  InferenceSession: { create(data: Uint8Array, options?: InferenceSession.SessionOptions): Promise<InferenceSession> };
  Tensor: typeof Tensor;
};

export interface ModelFiles {
  features: Uint8Array;
  encoder: Uint8Array;
  decoder: Uint8Array;
  vocabulary: string;
}

/** Magyar és angol szöveghez elég betűk. A modell 25 nyelvet ismer, de nem lehet neki megmondani, melyik jön. */
const LETTERS = /^[a-záéíóöőúüű\d\p{P}\p{S}▁\s]+$/iu;

export function readVocabulary(text: string, letters: RegExp | null = LETTERS): { pieces: string[]; allowed: Uint8Array } {
  const pieces: string[] = [];
  for (const line of text.split('\n')) {
    const cut = line.lastIndexOf(' ');
    if (cut > 0) pieces[Number(line.slice(cut + 1))] = line.slice(0, cut);
  }
  return { pieces, allowed: Uint8Array.from(pieces, (p) => (!letters || letters.test(p) ? 1 : 0)) };
}

/**
 * Beszédfelismerés az NVIDIA Parakeet TDT 0.6b v3 modellel, a böngészőben.
 * Mohó dekódolás: lépésenként a legvalószínűbb betűcsoport, és hogy mennyit ugorjunk előre az időben.
 */
export class Recognizer {
  private readonly blank: number;

  private constructor(
    private readonly runtime: Runtime, private readonly features: InferenceSession, private readonly encoder: InferenceSession,
    private readonly decoder: InferenceSession, private readonly pieces: string[], private readonly allowed: Uint8Array,
  ) {
    this.blank = pieces.length - 1;
  }

  static async load(runtime: Runtime, files: ModelFiles, letters?: RegExp | null): Promise<Recognizer> {
    const { pieces, allowed } = readVocabulary(files.vocabulary, letters);
    const options = { executionProviders: ['wasm'] };
    const features = await runtime.InferenceSession.create(files.features, options);
    const decoder = await runtime.InferenceSession.create(files.decoder, options);
    const encoder = await runtime.InferenceSession.create(files.encoder, options);
    return new Recognizer(runtime, features, encoder, decoder, pieces, allowed);
  }

  /** Legfeljebb kb. fél perc hang, 16 kHz-en, egy csatornán. */
  async transcribe(sound: Float32Array): Promise<Token[]> {
    const { Tensor: T } = this.runtime;
    const long = (n: number) => new T('int64', BigInt64Array.of(BigInt(n)), [1]);
    const heard = await this.features.run({ waveforms: new T('float32', sound, [1, sound.length]), waveforms_lens: long(sound.length) });
    const encoded = await this.encoder.run({ audio_signal: heard.features, length: heard.features_lens });
    const [, depth, stride] = encoded.outputs.dims;
    const frames = Number((encoded.encoded_lengths.data as BigInt64Array)[0]);
    const signal = encoded.outputs.data as Float32Array;

    const zeros = () => new T('float32', new Float32Array(2 * 640), [2, 1, 640]) as TypedTensor<'float32'>;
    const one = new T('int32', Int32Array.of(1), [1]);
    let states: [Tensor, Tensor] = [zeros(), zeros()];
    let previous = this.blank;
    const tokens: Token[] = [];
    for (let frame = 0, count = 0; frame < frames;) {
      const slice = new Float32Array(depth);
      for (let i = 0; i < depth; i++) slice[i] = signal[i * stride + frame];
      const next = await this.decoder.run({
        encoder_outputs: new T('float32', slice, [1, depth, 1]),
        targets: new T('int32', Int32Array.of(previous), [1, 1]),
        target_length: one,
        input_states_1: states[0],
        input_states_2: states[1],
      });
      const scores = next.outputs.data as Float32Array;
      const { best, sure } = this.choose(scores);
      let skip = 0;
      for (let i = this.blank + 2; i < scores.length; i++) if (scores[i] > scores[this.blank + 1 + skip]) skip = i - this.blank - 1;

      if (best !== this.blank) {
        tokens.push({ text: this.pieces[best], from: frame * FRAME, to: (frame + Math.max(1, skip)) * FRAME, sure });
        previous = best;
        states = [next.output_states_1, next.output_states_2];
      }
      count++;
      if (skip === 0 && (best === this.blank || count >= MAX_PER_FRAME)) skip = 1;
      if (skip > 0) count = 0;
      frame += skip;
    }
    return tokens;
  }

  /** A legvalószínűbb megengedett betűcsoport, és a valószínűsége. */
  private choose(scores: Float32Array): { best: number; sure: number } {
    let best = this.blank;
    for (let i = 0; i <= this.blank; i++) if (scores[i] > scores[best] && this.allowed[i]) best = i;
    let sum = 0;
    for (let i = 0; i <= this.blank; i++) sum += Math.exp(scores[i] - scores[best]);
    return { best, sure: 1 / sum };
  }

  async close() {
    await Promise.all([this.features.release(), this.encoder.release(), this.decoder.release()]);
  }
}

/** Betűcsoportokból szavak; az írásjel az előtte lévő szóhoz tartozik. */
export function toWords(tokens: readonly Token[], offset = 0): Word[] {
  const words: Word[] = [];
  for (const { text, from, to, sure } of tokens) {
    const fresh = text.startsWith('▁');
    const letters = text.replaceAll('▁', '');
    const last = words[words.length - 1];
    if (last && !fresh) {
      last.text += letters;
      // Az írásjel bizonytalansága és ideje nem számít: attól a szó még jó.
      if (/[\p{L}\d]/u.test(letters)) {
        last.to = to + offset;
        last.sure = Math.min(last.sure, sure);
      }
    } else if (letters) {
      words.push({ text: letters, from: from + offset, to: to + offset, sure });
    } else if (fresh) {
      words.push({ text: '', from: from + offset, to: to + offset, sure });
    }
  }
  return words.filter((w) => w.text);
}
