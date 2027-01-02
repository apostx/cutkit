import type { OpenMedia } from '../media/open';
import { renderPcm } from './render';

const FULL = 48_000;

/** Aluláteresztő szűrő, mielőtt `factor` mintából egyet hagyunk: nélküle a magas hangok visszatükröződnének a beszéd sávjába. */
export function lowPass(factor: number): Float32Array {
  const half = 5 * factor;
  const cutoff = 0.38 / factor;
  const taps = Float32Array.from({ length: 2 * half + 1 }, (_, i) => {
    const t = i - half;
    const sinc = t === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * t) / (Math.PI * t);
    return sinc * (0.54 + 0.46 * Math.cos((Math.PI * t) / half));
  });
  const sum = taps.reduce((a, b) => a + b, 0);
  return taps.map((v) => v / sum);
}

/** Egy hangsáv [start, end) része egy csatornán, alacsony mintavételen, torzítás nélkül. A `rate` a 48 kHz osztója. */
export async function* narrow(audio: NonNullable<OpenMedia['audio']>, start: number, end: number, rate: number): AsyncGenerator<Float32Array<ArrayBuffer>, void, void> {
  const factor = FULL / rate;
  const taps = lowPass(factor);
  const half = (taps.length - 1) / 2;
  /** Az előző blokk vége, hogy a szűrő a határon is teljes legyen; `next`: a következő kimeneti minta közepe ebben a pufferben. */
  let held = new Float32Array(half);
  let next = half;
  const filter = (input: Float32Array): Float32Array<ArrayBuffer> => {
    const count = Math.max(0, Math.ceil((input.length - half - next) / factor));
    const out = new Float32Array(count);
    for (let n = 0; n < count; n++, next += factor) {
      let sum = 0;
      for (let i = 0; i < taps.length; i++) sum += input[next - half + i] * taps[i];
      out[n] = sum;
    }
    const from = Math.min(input.length, next - half);
    held = input.slice(from);
    next -= from;
    return out;
  };
  const join = (block: Float32Array) => {
    const all = new Float32Array(held.length + block.length);
    all.set(held);
    all.set(block, held.length);
    return all;
  };
  for await (const [left, right] of renderPcm([{ sourceId: 'x', start, end, outStart: 0, muted: false }], new Map([['x', { audio }]]), FULL)) {
    const mono = new Float32Array(left.length);
    for (let i = 0; i < left.length; i++) mono[i] = (left[i] + right[i]) / 2;
    const out = filter(join(mono));
    if (out.length) yield out;
  }
  const rest = filter(join(new Float32Array(half)));
  if (rest.length) yield rest;
}
