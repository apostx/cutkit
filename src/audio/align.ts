import type { OpenMedia } from '../media/open';
import { Fft } from './fft';
import { narrow } from './narrow';
import { renderPcm } from './render';

/**
 * Két, egyszerre készült hangfelvétel egymáshoz igazítása. Először a hangerő-ugrások mintázatát vetjük össze az egész
 * felvételen (10 ms-os lépésekben), aztán egy hangos részen magát a hullámot, így a végeredmény ezredmásodpercnél pontosabb.
 */
const RATE = 8000;
const HOP = RATE / 100;
type Audio = NonNullable<OpenMedia['audio']>;

const render = (audio: Audio, start: number, end: number) =>
  renderPcm([{ sourceId: 'x', start, end, outStart: 0, muted: false }], new Map([['x', { audio }]]), RATE);

/** Hol és mennyire erősödik fel hirtelen a hang; a két mikrofon eltérő hangereje és hangszíne így nem számít. */
async function jumps(audio: Audio, onProgress: (ratio: number) => void, signal?: AbortSignal): Promise<Float32Array> {
  const duration = await audio.computeDuration();
  const levels: number[] = [];
  let sum = 0;
  let count = 0;
  let last = 0;
  for await (const [left, right] of render(audio, 0, duration)) {
    signal?.throwIfAborted();
    for (let i = 0; i < left.length; i++) {
      const x = left[i] + right[i];
      sum += (x - last) ** 2; // a különbség kiszűri a mély morajt
      last = x;
      if (++count === HOP) {
        levels.push(Math.log10(sum / HOP + 1e-7));
        sum = count = 0;
      }
    }
    onProgress(Math.min(1, (levels.length * HOP) / RATE / duration));
  }
  const rises = Float32Array.from(levels, (v, i) => Math.max(0, v - (levels[i - 3] ?? v)));
  const mean = rises.reduce((a, b) => a + b, 0) / Math.max(1, rises.length);
  return rises.map((v) => v - mean);
}

/** Σ a[n + eltolás] · b[n] minden eltolásra; a negatív eltolások a tömb végén. */
function correlate(a: Float32Array, b: Float32Array): Float32Array {
  const size = 2 ** Math.ceil(Math.log2(a.length + b.length + 1));
  const fft = new Fft(size);
  const pad = (x: Float32Array) => {
    const re = new Float32Array(size);
    re.set(x);
    return [re, new Float32Array(size)] as const;
  };
  const [ar, ai] = pad(a);
  const [br, bi] = pad(b);
  fft.run(ar, ai);
  fft.run(br, bi);
  for (let i = 0; i < size; i++) {
    const re = ar[i] * br[i] + ai[i] * bi[i];
    ai[i] = ai[i] * br[i] - ar[i] * bi[i];
    ar[i] = re;
  }
  fft.run(ar, ai, true);
  return ar;
}

const shiftOf = (index: number, size: number) => (index > size / 2 ? index - size : index);

export function bestShift(a: Float32Array, b: Float32Array, apart: number): { shift: number; sure: number } {
  const scores = correlate(a, b);
  let top = 0;
  for (let i = 1; i < scores.length; i++) if (scores[i] > scores[top]) top = i;
  const shift = shiftOf(top, scores.length);
  let second = 1e-9;
  for (let i = 0; i < scores.length; i++) if (Math.abs(shiftOf(i, scores.length) - shift) > apart) second = Math.max(second, scores[i]);
  return { shift, sure: scores[top] / second };
}

async function collect(audio: Audio, start: number, seconds: number): Promise<Float32Array> {
  const out = new Float32Array(Math.round(seconds * RATE));
  let at = 0;
  let last = 0;
  for await (const block of narrow(audio, start, start + seconds, RATE)) {
    for (let i = 0; i < block.length && at < out.length; i++) {
      const x = block[i];
      out[at++] = x - last;
      last = x;
    }
  }
  return out;
}

export interface Alignment {
  /** A külső hang ennyivel tart később, mint a videó (negatív, ha előbb indították a videót). */
  offset: number;
  /** Mennyivel jobb a legjobb egyezés a következőnél; 1,3 alatt nem megbízható. */
  sure: number;
}

export async function align(video: Audio, external: Audio, onProgress: (ratio: number) => void = () => {}, signal?: AbortSignal): Promise<Alignment> {
  const own = await jumps(video, (r) => onProgress(r / 2), signal);
  const other = await jumps(external, (r) => onProgress(0.5 + r / 2), signal);
  const { shift, sure } = bestShift(other, own, 50);

  // A közös rész leghangosabb pár másodpercén pontosítunk.
  const seconds = 6;
  const window = seconds * 100;
  let best = -1;
  let loudest = -Infinity;
  for (let i = Math.max(0, -shift); i + window <= Math.min(own.length, other.length - shift); i += 100) {
    let sum = 0;
    for (let k = i; k < i + window; k++) sum += Math.abs(own[k]);
    if (sum > loudest) [best, loudest] = [i, sum];
  }
  let offset = shift / 100;
  if (best >= 0) {
    const margin = 0.05;
    const a = await collect(external, best / 100 + offset - margin, seconds + 2 * margin);
    const b = await collect(video, best / 100, seconds);
    const reach = Math.round(2 * margin * RATE);
    let [top, score] = [Math.round(margin * RATE), -Infinity];
    for (let lag = 0; lag <= reach; lag++) {
      let sum = 0;
      for (let i = 0; i < b.length; i += 2) sum += a[i + lag] * b[i];
      if (sum > score) [top, score] = [lag, sum];
    }
    offset += top / RATE - margin;
  }
  return { offset, sure };
}
