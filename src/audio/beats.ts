import { Fft } from './fft';
import { RATE } from './loudness';
import type { Pcm } from './pcm';

/** 10 ms-onként mérjük, mennyi új hang indul. */
const HOP = RATE / 100;
const SIZE = 2048;
const BANDS = 24;
const EDGES = Array.from({ length: BANDS + 1 }, (_, i) => Math.round(((40 * (9000 / 40) ** (i / BANDS)) / RATE) * SIZE));

/** Legalább ennyire hasonlítson önmagára egy ütemmel eltolva (0–1); zajnál ez nulla körüli. */
const RHYTHM = 0.1;

/** A zene ütemei: hangindulások → tempó → a legjobban illeszkedő egyenletes sorozat (Ellis, 2007). */
export class BeatTracker {
  private readonly onsets: number[] = [];
  private readonly fft = new Fft(SIZE);
  private readonly history = new Float32Array(SIZE);
  private before = new Float32Array(BANDS);
  private pending = 0;

  add([left, right]: Pcm) {
    for (let i = 0; i < left.length;) {
      const count = Math.min(HOP - this.pending, left.length - i);
      const at = SIZE - HOP + this.pending;
      for (let k = 0; k < count; k++) this.history[at + k] = (left[i + k] + right[i + k]) / 2;
      this.pending += count;
      i += count;
      if (this.pending < HOP) continue;
      this.onsets.push(this.measure());
      this.history.copyWithin(0, HOP);
      this.pending = 0;
    }
  }

  private measure(): number {
    const re = new Float32Array(SIZE);
    const im = new Float32Array(SIZE);
    for (let i = 0; i < SIZE; i++) re[i] = this.history[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
    this.fft.run(re, im);
    const now = new Float32Array(BANDS);
    let rise = 0;
    for (let b = 0; b < BANDS; b++) {
      let sum = 0;
      for (let k = EDGES[b]; k < Math.max(EDGES[b] + 1, EDGES[b + 1]); k++) sum += Math.hypot(re[k], im[k]);
      now[b] = Math.log(1 + sum);
      rise += Math.max(0, now[b] - this.before[b]);
    }
    this.before = now;
    return rise;
  }

  /** Az ütemek ideje másodpercben, és a tempó percenként. Üres, ha nincs kivehető ritmus. */
  finish(): { beats: number[]; tempo: number } {
    const raw = this.onsets;
    const none = { beats: [], tempo: 0 };
    if (raw.length < 300) return none;
    // A lassú hangerőváltozás ne számítson: a helyi átlag fölötti rész kell.
    const sums = [0];
    for (const v of raw) sums.push(sums[sums.length - 1] + v);
    const flat = raw.map((v, i) => {
      const [a, b] = [Math.max(0, i - 50), Math.min(raw.length, i + 51)];
      return Math.max(0, v - (sums[b] - sums[a]) / (b - a));
    });
    const scale = Math.sqrt(flat.reduce((sum, v) => sum + v * v, 0) / flat.length);
    if (!(scale > 0.05)) return none; // kitartott hang vagy csend: semmi sem indul benne
    const onset = flat.map((v) => v / scale);

    const middle = onset.reduce((a, b) => a + b, 0) / onset.length;
    const spread = onset.reduce((sum, v) => sum + (v - middle) ** 2, 0) / onset.length;
    // Tempó: melyik eltolással hasonlít a legjobban önmagára; a 120 körüli az esélyesebb.
    const similar = (lag: number) => {
      let sum = 0;
      for (let i = lag; i < onset.length; i++) sum += (onset[i] - middle) * (onset[i - lag] - middle);
      return sum / (onset.length - lag) / spread;
    };
    let [period, best] = [0, -Infinity];
    for (let lag = 30; lag <= 110; lag++) {
      const score = (similar(lag) + 0.5 * similar(2 * lag)) * Math.exp(-0.5 * (Math.log2(lag / 50) / 0.7) ** 2);
      if (score > best) [period, best] = [lag, score];
    }

    // Zajban és beszédben nincs ismétlődés.
    if (Math.max(...[-1, 0, 1].map((d) => similar(period + d))) < RHYTHM) return none;

    // A legjobb ütemsorozat: minden ütem hangindulásra essen, és egyenletesen kövessék egymást.
    const total = new Float64Array(onset.length);
    const from = new Int32Array(onset.length).fill(-1);
    for (let i = 0; i < onset.length; i++) {
      let top = 0;
      for (let k = Math.round(period / 2); k <= 2 * period && k <= i; k++) {
        const value = total[i - k] - 60 * Math.log(k / period) ** 2;
        if (value > top) [top, from[i]] = [value, i - k];
      }
      total[i] = onset[i] + top;
    }
    let end = onset.length - 1;
    for (let i = onset.length - period; i < onset.length; i++) if (total[i] > total[end]) end = i;
    const beats: number[] = [];
    for (let i = end; i >= 0; i = from[i]) beats.unshift(i);
    // Az ütemeken jóval több hang kell induljon, mint máshol, különben csak képzeljük.
    const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
    const near = (i: number) => Math.max(onset[i - 1] ?? 0, onset[i], onset[i + 1] ?? 0);
    if (beats.length < 4 || mean(beats.map(near)) < 1.6 * mean(onset.map((_, i) => near(i)))) return none;
    // A mérőablak a hang indulása után telik meg, ezért a mért hely kicsit késik.
    return { beats: beats.map((i) => Math.max(0, i / 100 - 0.01)), tempo: Math.round(6000 / mean(beats.slice(1).map((b, i) => b - beats[i]))) };
  }
}
