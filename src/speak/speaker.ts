import type * as Ort from 'onnxruntime-web/wasm';

/** A beszéd mintavétele. */
export const VOICE_RATE = 24_000;
/** Ennél hosszabb szöveget egyszerre nem tud. */
const LONGEST = 500;
const STYLE = 256;

/** Kokoro-82M (Apache 2.0): kiejtésből angol beszéd. */
export class Speaker {
  private constructor(private readonly ort: typeof Ort, private readonly session: Ort.InferenceSession, private readonly ids: Map<string, number>) {}

  static async load(ort: typeof Ort, model: Uint8Array, vocabulary: string): Promise<Speaker> {
    const { model: { vocab } } = JSON.parse(vocabulary) as { model: { vocab: Record<string, number> } };
    return new Speaker(ort, await ort.InferenceSession.create(model, { executionProviders: ['wasm'] }), new Map(Object.entries(vocab)));
  }

  /** `voice` a hang stílusa minden hosszra; `speed` 1 fölött gyorsabb. */
  async say(phonemes: string, voice: Float32Array, speed = 1): Promise<Float32Array> {
    const { ort, ids } = this;
    const tokens = [...phonemes].flatMap((c) => ids.get(c) ?? []).slice(0, LONGEST);
    if (tokens.length === 0) return new Float32Array(0);
    const style = voice.slice(tokens.length * STYLE, (tokens.length + 1) * STYLE);
    const { waveform } = await this.session.run({
      input_ids: new ort.Tensor('int64', BigInt64Array.from([0, ...tokens, 0], BigInt), [1, tokens.length + 2]),
      style: new ort.Tensor('float32', style, [1, STYLE]), speed: new ort.Tensor('float32', Float32Array.of(speed), [1]),
    });
    return waveform.data as Float32Array;
  }
}
