import { Fft } from './fft';
import { RATE } from './loudness';
import type { Pcm } from './pcm';

/** 20 ms */
const HOP = RATE / 50;
const SIZE = 1024;
const BANDS = 18;
export const VOICE_STEP = HOP / RATE;

/** Beszédszerű (mel) frekvenciasávok határai 120 és 6000 Hz között, FFT-rekeszekben. */
const EDGES = Array.from({ length: BANDS + 2 }, (_, i) => {
  const mel = (f: number) => 2595 * Math.log10(1 + f / 700);
  const m = mel(120) + ((mel(6000) - mel(120)) * i) / (BANDS + 1);
  return ((700 * (10 ** (m / 2595) - 1)) / RATE) * SIZE;
});

/** Hangszín-lenyomat 20 ms-onként: ebből látszik, hogy két mondat ugyanúgy kezdődik-e. */
export class VoicePrint {
  private readonly frames: Float32Array[] = [];
  private readonly fft = new Fft(SIZE);
  private readonly history = new Float32Array(SIZE);
  private pending = 0;

  add([left, right]: Pcm) {
    for (let i = 0; i < left.length;) {
      const count = Math.min(HOP - this.pending, left.length - i);
      const at = SIZE - HOP + this.pending;
      for (let k = 0; k < count; k++) this.history[at + k] = (left[i + k] + right[i + k]) / 2;
      this.pending += count;
      i += count;
      if (this.pending < HOP) continue;
      this.frames.push(this.analyze());
      this.history.copyWithin(0, HOP);
      this.pending = 0;
    }
  }

  private analyze(): Float32Array {
    const re = new Float32Array(SIZE);
    const im = new Float32Array(SIZE);
    for (let i = 0; i < SIZE; i++) re[i] = this.history[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
    this.fft.run(re, im);
    const out = new Float32Array(BANDS);
    for (let b = 0; b < BANDS; b++) {
      const [low, middle, high] = [EDGES[b], EDGES[b + 1], EDGES[b + 2]];
      let sum = 0;
      for (let k = Math.max(1, Math.ceil(low)); k < high; k++) {
        const weight = k < middle ? (k - low) / (middle - low) : (high - k) / (high - middle);
        sum += weight * (re[k] ** 2 + im[k] ** 2);
      }
      out[b] = Math.log(sum + 1e-7);
    }
    return out;
  }

  /** Egy szakasz lenyomata, a hangerőtől és a mikrofon színezetétől függetlenítve. */
  private slice(from: number, seconds: number): Float32Array[] {
    const start = Math.max(0, Math.round(from / VOICE_STEP));
    const part = this.frames.slice(start, start + Math.round(seconds / VOICE_STEP));
    const mean = new Float32Array(BANDS);
    for (const frame of part) for (let b = 0; b < BANDS; b++) mean[b] += frame[b] / part.length;
    let spread = 1e-3;
    for (const frame of part) for (let b = 0; b < BANDS; b++) spread += (frame[b] - mean[b]) ** 2 / (part.length * BANDS);
    return part.map((frame) => frame.map((v, b) => (v - mean[b]) / Math.sqrt(spread)));
  }

  /**
   * Mennyire különbözik a két helyen induló beszéd? 0 = ugyanaz; független mondatoknál 1 körüli.
   * Dinamikus idővetemítés: a másodszorra gyorsabban vagy lassabban mondott szavakat is egymáshoz illeszti.
   */
  distance(a: number, b: number, seconds = 1.2): number {
    const x = this.slice(a, seconds);
    const y = this.slice(b, seconds);
    if (x.length < 25 || y.length < 25) return Infinity;
    const reach = 18;
    const infinite = 1e9;
    let previous = new Float64Array(y.length + 1).fill(infinite);
    previous[0] = 0;
    for (let i = 1; i <= x.length; i++) {
      const row = new Float64Array(y.length + 1).fill(infinite);
      for (let j = Math.max(1, i - reach); j <= Math.min(y.length, i + reach); j++) {
        let d = 0;
        for (let k = 0; k < BANDS; k++) d += (x[i - 1][k] - y[j - 1][k]) ** 2;
        row[j] = Math.sqrt(d / BANDS) + Math.min(previous[j - 1], previous[j] + 0.15, row[j - 1] + 0.15);
      }
      previous = row;
    }
    // A két vége közül a jobbik: nem kell pont ugyanott tartania a két mondatnak.
    let best = infinite;
    for (let j = Math.max(1, x.length - reach); j <= y.length; j++) best = Math.min(best, previous[j]);
    return best / x.length;
  }
}
