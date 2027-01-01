import type * as Ort from 'onnxruntime-web/wasm';
import { Tokens } from './tokens';

const LAYERS = 6;
const HEADS = 8;
const DEPTH = 64;
/** Ezzel indul a fordítás, és ezt sosem írhatja le. */
const START = 62_521;

/** Magyarról angolra, mondatonként; mindig a legvalószínűbb folytatást választja. */
export class Translator {
  private constructor(private readonly ort: typeof Ort, private readonly tokens: Tokens, private readonly encoder: Ort.InferenceSession, private readonly decoder: Ort.InferenceSession) {}

  static async load(ort: typeof Ort, files: { tokens: Uint8Array; hungarian: Uint8Array; encoder: Uint8Array; decoder: Uint8Array }): Promise<Translator> {
    const options = { executionProviders: ['wasm'] };
    return new Translator(ort, new Tokens(new TextDecoder().decode(files.tokens), files.hungarian), await ort.InferenceSession.create(files.encoder, options), await ort.InferenceSession.create(files.decoder, options));
  }

  async translate(text: string): Promise<string> {
    const { ort, tokens } = this;
    const ids = tokens.encode(text);
    if (ids.length < 2) return '';
    const long = (values: readonly number[]) => new ort.Tensor('int64', BigInt64Array.from(values, BigInt), [1, values.length]);
    const mask = long(ids.map(() => 1));
    const { last_hidden_state: seen } = await this.encoder.run({ input_ids: long(ids), attention_mask: mask });
    const empty = () => new ort.Tensor('float32', new Float32Array(0), [1, HEADS, 0, DEPTH]);
    let past: Record<string, Ort.Tensor> = {};
    for (let l = 0; l < LAYERS; l++) for (const side of ['decoder', 'encoder']) for (const k of ['key', 'value']) past[`past_key_values.${l}.${side}.${k}`] = empty();
    const out: number[] = [];
    let last = START;
    // Az angol ritkán sokkal hosszabb; ha mégis, a háló belegabalyodott.
    for (let step = 0; step < 2 * ids.length + 12; step++) {
      const result = await this.decoder.run({
        input_ids: long([last]), encoder_hidden_states: seen, encoder_attention_mask: mask,
        use_cache_branch: new ort.Tensor('bool', [step > 0], [1]), ...past,
      });
      const scores = result.logits.data as Float32Array;
      let best = 0;
      for (let i = 1; i < scores.length; i++) if (i !== START && scores[i] > scores[best]) best = i;
      if (best === tokens.end || looping(out, best)) break;
      out.push(best);
      last = best;
      past = Object.fromEntries(Object.entries(past).map(([name, before]) => {
        const now = result[name.replace('past_key_values', 'present')];
        // A bemenetre figyelő rész az első lépés után már nem változik.
        return [name, step > 0 && name.includes('.encoder.') ? before : now];
      }));
    }
    return tokens.decode(out);
  }
}

/** Ugyanazt a pár szót ismételgeti. */
function looping(out: readonly number[], next: number): boolean {
  const list = [...out, next];
  for (const size of [1, 2, 3, 4]) {
    const tail = list.slice(-size).join();
    if (list.length >= 4 * size && [2, 3, 4].every((n) => list.slice(-n * size, -(n - 1) * size).join() === tail)) return true;
  }
  return false;
}
