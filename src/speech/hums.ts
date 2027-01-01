import { Fft } from '../audio/fft';
import { SPEECH_RATE, type Word } from './recognizer';

/**
 * A felismerő a hezitálást („ööö”) nem írja le, csak rés marad a helyén. Itt a résekben keressük meg: hosszan kitartott,
 * alig változó, ö-szerű hang, legalább az egyik oldalán szünettel. EP-felszólalásokon kimért határokkal.
 */
const HOP = SPEECH_RATE / 100;
const FRAME = 640;
const SIZE = 2048;
/** Ennél rövidebb rést nem nézünk. */
const SHORTEST_GAP = 0.3;
/** A rendes magánhangzó ennél rövidebb. */
const SHORTEST = 0.28;
const IN_GAP = 18;
/** Az „ö” első két formánsa, Hz. */
const FIRST = [440, 630] as const;
const SECOND = [1240, 1740] as const;
const STEADY = 0.5;
const PAUSE = -15;
/** Eddig ugyanaz a hang: átlagos eltérés sávonként, természetes logaritmusban. */
const SAME = 0.75;

const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1] ?? 0;
const mean = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0) / Math.max(1, values.length);

class Frames {
  readonly count: number;
  private readonly fft = new Fft(SIZE);
  readonly levels: Float32Array;
  private readonly voices = new Map<number, boolean>();

  constructor(private readonly sound: Float32Array) {
    this.count = Math.max(0, Math.floor((sound.length - FRAME) / HOP));
    this.levels = Float32Array.from({ length: this.count }, (_, i) => {
      let sum = 0;
      for (let k = i * HOP; k < i * HOP + FRAME; k++) sum += sound[k] ** 2;
      return 10 * Math.log10(sum / FRAME + 1e-10);
    });
  }

  private spectrum(i: number): Float32Array {
    const re = new Float32Array(SIZE);
    const im = new Float32Array(SIZE);
    for (let k = 0; k < FRAME; k++) re[k] = this.sound[i * HOP + k] * (0.5 - 0.5 * Math.cos((2 * Math.PI * k) / FRAME));
    this.fft.run(re, im);
    return re.map((v, k) => v * v + im[k] * im[k]);
  }

  /** Van hangmagassága (70–350 Hz)? */
  voiced(i: number): boolean {
    const known = this.voices.get(i);
    if (known !== undefined) return known;
    const re = this.spectrum(i);
    this.fft.run(re, new Float32Array(SIZE));
    let top = 0;
    for (let lag = 45; lag < 228; lag++) top = Math.max(top, re[lag]);
    const voiced = top > 0.5 * re[0];
    this.voices.set(i, voiced);
    return voiced;
  }

  /** Húsz sáv logaritmikus szintje 100 és 4100 Hz között. */
  bands(i: number): number[] {
    const power = this.spectrum(i);
    const width = SPEECH_RATE / SIZE;
    return Array.from({ length: 20 }, (_, b) => {
      const [from, to] = [Math.round((100 + b * 200) / width), Math.round((300 + b * 200) / width)];
      let sum = 0;
      for (let k = from; k < to; k++) sum += Math.sqrt(power[k]);
      return Math.log(sum / (to - from) + 1e-5);
    });
  }

  /** A hang két legalsó formánsa: lineáris predikcióval kapott burkoló csúcsai 8 kHz-en. */
  formants(i: number): [number, number] | null {
    const ORDER = 10;
    const length = 256;
    const x = new Float64Array(length);
    for (let k = 0; k < length; k++) {
      const at = i * HOP + 2 * k;
      x[k] = (this.sound[at] - (k ? 0.94 * this.sound[at - 2] : 0)) * (0.54 - 0.46 * Math.cos((2 * Math.PI * k) / (length - 1)));
    }
    const r = Array.from({ length: ORDER + 1 }, (_, lag) => {
      let sum = 0;
      for (let k = lag; k < length; k++) sum += x[k] * x[k - lag];
      return sum;
    });
    if (r[0] < 1e-9) return null;
    let error = (r[0] *= 1.0001);
    let a = [1];
    for (let n = 1; n <= ORDER; n++) {
      let sum = r[n];
      for (let k = 1; k < n; k++) sum += a[k] * r[n - k];
      const reflect = -sum / error;
      a = Array.from({ length: n + 1 }, (_, k) => (a[k] ?? 0) + reflect * (a[n - k] ?? 0));
      error *= 1 - reflect * reflect;
      if (error <= 0) return null;
    }
    const peaks: number[] = [];
    let [before, last] = [0, 0];
    for (let hz = 180; hz <= 3600 && peaks.length < 2; hz += 20) {
      let [re, im] = [0, 0];
      a.forEach((v, k) => {
        re += v * Math.cos((2 * Math.PI * hz * k) / 8000);
        im -= v * Math.sin((2 * Math.PI * hz * k) / 8000);
      });
      const level = 1 / (re * re + im * im);
      if (last > before && last >= level && hz > 220) peaks.push(hz - 20);
      [before, last] = [last, level];
    }
    return peaks.length === 2 ? [peaks[0], peaks[1]] : null;
  }
}

export type HeardWord = Word & { hum?: boolean };

/** A szavak közé beszúrja a hezitálásokat. A szavak és a hang ugyanannak a részletnek az elejétől számolnak. */
export function addHums(words: readonly Word[], sound: Float32Array): HeardWord[] {
  const out: HeardWord[] = words.map((w) => ({ ...w }));
  const frames = new Frames(sound);
  if (frames.count < 50) return out;
  const loud = Float32Array.from(frames.levels).sort()[Math.floor(frames.count * 0.9)] - 15;
  const sings = (i: number) => i >= 0 && i < frames.count && frames.levels[i] > loud && frames.voiced(i);
  const hums: HeardWord[] = [];
  for (let g = 0; g <= words.length; g++) {
    const [from, to] = [words[g - 1]?.to ?? 0, words[g]?.from ?? sound.length / SPEECH_RATE];
    if (to - from < SHORTEST_GAP - 1e-6) continue;
    // A résben lévő leghosszabb zöngés futam…
    let [start, end] = [0, 0];
    for (let i = Math.round(from * 100), run = i; i <= Math.min(frames.count, Math.round(to * 100)); i++) {
      if (i < Math.round(to * 100) && sings(i)) continue;
      if (i - run > end - start) [start, end] = [run, i];
      run = i + 1;
    }
    if (end - start < IN_GAP) continue;
    const middle = Array.from({ length: end - start - 6 }, (_, k) => start + 3 + k);
    const bands = middle.map((i) => frames.bands(i));
    const centers = bands[0].map((_, b) => mean(bands.map((row) => row[b])));
    // …a résen kívül is folytatódhat, mert a felismerő a szavak idejét elvétheti. De csak amíg ugyanaz a hang szól:
    // ha szünet nélkül egy szó jön utána, az már nem a hezitálás része.
    const same = (i: number) => sings(i) && mean(frames.bands(i).map((v, b) => Math.abs(v - centers[b]))) < SAME;
    while (same(start - 1)) start--;
    while (same(end)) end++;
    if ((end - start) / 100 < SHORTEST) continue;
    const level = mean(middle.map((i) => frames.levels[i]));
    const quiet = (a: number, b: number) => mean([...frames.levels.subarray(Math.max(0, a), Math.max(1, b))]) - level;
    if (Math.min(quiet(middle[0] - 15, middle[0] - 7), quiet(middle[middle.length - 1] + 8, middle[middle.length - 1] + 16)) > PAUSE) continue;
    const spread = mean(centers.map((center, b) => Math.sqrt(mean(bands.map((row) => (row[b] - center) ** 2)))));
    if (spread > STEADY) continue;
    const peaks = middle.filter((_, k) => k % 2 === 0).flatMap((i) => { const f = frames.formants(i); return f ? [f] : []; });
    const [first, second] = [median(peaks.map((p) => p[0])), median(peaks.map((p) => p[1]))];
    if (first < FIRST[0] || first > FIRST[1] || second < SECOND[0] || second > SECOND[1]) continue;
    // A keret közepe számít: a futam szélein fél keretnyi már más hang.
    const hum: HeardWord = { text: 'ööö', from: start / 100 + 0.01, to: end / 100 + 0.03, sure: 1, hum: true };
    if (out[g - 1]) out[g - 1].to = Math.max(out[g - 1].from, Math.min(out[g - 1].to, hum.from));
    if (out[g]) {
      out[g].from = Math.max(out[g].from, hum.to);
      out[g].to = Math.max(out[g].to, out[g].from + 0.05);
    }
    hums.push(hum);
  }
  return [...out, ...hums].sort((a, b) => a.from - b.from);
}
