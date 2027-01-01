import { Fft960 } from './fft960';
import { silence, type Pcm } from './pcm';

/**
 * DeepFilterNet3 (Schröter és mások, 2023; MIT): beszédet választ el bármilyen zajtól. A háló csak azt mondja meg, sávonként
 * mennyit engedjen át, és a mélyebb hangoknál hogyan szűrje az egymás utáni ablakokat; a jelfeldolgozás itt van.
 */
const SIZE = 960;
const HOP = SIZE / 2;
const BINS = SIZE / 2 + 1;
export const BANDS = 32;
/** Ennyi vonalat szűr a mély szűrő (0–4,8 kHz), öt ablakból, kettőt előre is nézve. */
export const DEEP = 96;
export const ORDER = 5;
const AHEAD = 2;
/** A kiegyenlítés tehetetlensége: kb. 1 másodperc. */
const ALPHA = 0.99;
const SCALE = 1 / SIZE;

/** A háló egy futása T ablakra: a sávok átengedése [T, 32], és a mély szűrő együtthatói [5, T, 96, 2]. */
export type DeepModel = (bands: Float32Array, spectrum: Float32Array, frames: number) => Promise<{ mask: Float32Array; filter: Float32Array }>;

/** Egyszerre ennyi ablakot ad a hálónak (10 másodperc), előtte ennyi bemelegítéssel, utána ennyi előretekintéssel. */
const CHUNK = 1000;
const WARM = 150;
const LATE = 6;

/** A hallás szerint egyre szélesebb sávok; mindegyikben legalább két vonal. */
export const WIDTHS: readonly number[] = (() => {
  const erb = (f: number) => 9.265 * Math.log1p(f / (24.7 * 9.265));
  const back = (n: number) => 24.7 * 9.265 * (Math.exp(n / 9.265) - 1);
  const [low, high] = [erb(0), erb(24_000)];
  const step = (high - low) / BANDS;
  const widths: number[] = [];
  let previous = 0;
  let over = 0;
  for (let i = 1; i <= BANDS; i++) {
    const at = Math.round(back(low + i * step) / (48_000 / SIZE));
    let count = at - previous - over;
    over = count < 2 ? 2 - count : 0;
    count = Math.max(2, count);
    widths.push(count);
    previous = at;
  }
  widths[BANDS - 1]++;
  const extra = widths.reduce((a, b) => a + b, 0) - BINS;
  if (extra > 0) widths[BANDS - 1] -= extra;
  return widths;
})();
const BAND_OF = Uint8Array.from(WIDTHS.flatMap((width, band) => Array<number>(width).fill(band)));

const WINDOW = Float32Array.from({ length: SIZE }, (_, i) => Math.sin((Math.PI / 2) * Math.sin((Math.PI * (i + 0.5)) / SIZE) ** 2));

interface Frame {
  /** Bal és jobb csatorna színképe. */
  spectra: [re: Float32Array, im: Float32Array][];
  bands: Float32Array;
  low: Float32Array;
  /** Változatlanul megy át. */
  through: boolean;
}

/** Ekkora beszédszinten tanult a háló (LUFS); a nagyon halk beszédet zajnak nézné. */
const SPEECH_LEVEL = -28;
/** A mért hangerőhöz tartozó szorzó a háló bemenetére. */
export const boostFor = (loudness: number) => (Number.isFinite(loudness) ? 10 ** (Math.min(50, Math.max(-20, SPEECH_LEVEL - loudness)) / 20) : 1);
/** Ennyi marad az eredetiből, hogy a beszéd ne lógjon a teljes csendben. */
const KEEP = 0.04;

/**
 * Az adatfolyam megtisztítva; ugyanannyi minta jön ki, mint amennyi bement, elcsúszás nélkül. A `boost` mondja meg, az adott
 * mintánál mennyivel kell szorozni a hangot, hogy a beszéd a szokásos szinten legyen; csak a háló látja így, a kimenet hangereje marad.
 */
export async function* deepClean(input: AsyncIterable<Pcm>, model: DeepModel, boost: (frame: number) => number = () => 1): AsyncGenerator<Pcm, void, void> {
  const fft = new Fft960();
  const bandState = Float64Array.from({ length: BANDS }, (_, i) => -60 - (30 * i) / (BANDS - 1));
  const unitState = Float64Array.from({ length: DEEP }, (_, i) => 0.001 + ((0.0001 - 0.001) * i) / (DEEP - 1));
  const held: Pcm = [new Float32Array(SIZE), new Float32Array(SIZE)];
  const tail: Pcm = [new Float32Array(HOP), new Float32Array(HOP)];
  const frames: Frame[] = [];
  /** A `frames` első eleme hányadik ablak; és hány ablak készült el teljesen. */
  let first = 0;
  let finished = 0;
  let filled = 0;
  let received = 0;
  let sent = 0;

  const analyze = () => {
    const [re, im] = [new Float32Array(SIZE), new Float32Array(SIZE)];
    for (let i = 0; i < SIZE; i++) {
      re[i] = held[0][i] * WINDOW[i];
      im[i] = held[1][i] * WINDOW[i];
    }
    // Két valós jel egyetlen komplex átalakítással.
    fft.run(re, im);
    const [lr, li, rr, ri] = Array.from({ length: 4 }, () => new Float32Array(BINS));
    for (let k = 0; k < BINS; k++) {
      const j = (SIZE - k) % SIZE;
      lr[k] = ((re[k] + re[j]) / 2) * SCALE;
      li[k] = ((im[k] - im[j]) / 2) * SCALE;
      rr[k] = ((im[k] + im[j]) / 2) * SCALE;
      ri[k] = ((re[j] - re[k]) / 2) * SCALE;
    }
    const gain = boost(Math.max(0, (first + frames.length) * HOP));
    const through = gain === 0; // intró, outró: ehhez nem nyúlunk
    const bands = new Float32Array(BANDS);
    const low = new Float32Array(2 * DEEP);
    for (let k = 0; k < BINS; k++) {
      const [a, b] = [((lr[k] + rr[k]) / 2) * gain, ((li[k] + ri[k]) / 2) * gain];
      bands[BAND_OF[k]] += (a * a + b * b) / WIDTHS[BAND_OF[k]];
      if (k >= DEEP) continue;
      unitState[k] = Math.hypot(a, b) * (1 - ALPHA) + unitState[k] * ALPHA;
      const scale = 1 / Math.sqrt(unitState[k]);
      low[k] = a * scale;
      low[DEEP + k] = b * scale;
    }
    for (let b = 0; b < BANDS; b++) {
      const db = 10 * Math.log10(bands[b] + 1e-10);
      bandState[b] = db * (1 - ALPHA) + bandState[b] * ALPHA;
      bands[b] = (db - bandState[b]) / 40;
    }
    frames.push({ spectra: [[lr, li], [rr, ri]], bands, low, through });
  };

  /** A következő `count` ablak megszűrve és hanggá visszaalakítva. */
  const finish = async (count: number): Promise<Pcm> => {
    const from = Math.max(first, finished - WARM);
    const to = Math.min(first + frames.length, finished + count + LATE);
    const total = to - from;
    const bands = new Float32Array(total * BANDS);
    const low = new Float32Array(2 * total * DEEP);
    for (let t = 0; t < total; t++) {
      const frame = frames[from - first + t];
      bands.set(frame.bands, t * BANDS);
      low.set(frame.low.subarray(0, DEEP), t * DEEP);
      low.set(frame.low.subarray(DEEP), (total + t) * DEEP);
    }
    const { mask, filter } = await model(bands, low, total);
    const out = silence(count * HOP);
    const [re, im] = [new Float32Array(SIZE), new Float32Array(SIZE)];
    for (let n = 0; n < count; n++) {
      const t = finished - from + n;
      const at = finished - first + n;
      const clean = frames[at].through ? frames[at].spectra : frames[at].spectra.map(([a, b], channel): [Float32Array, Float32Array] => {
        const [cr, ci] = [new Float32Array(BINS), new Float32Array(BINS)];
        for (let k = DEEP; k < BINS; k++) {
          const gain = mask[t * BANDS + BAND_OF[k]];
          cr[k] = a[k] * gain;
          ci[k] = b[k] * gain;
        }
        for (let o = 0; o < ORDER; o++) {
          const near = frames[at + o - (ORDER - 1 - AHEAD)];
          if (!near) continue;
          const [x, y] = near.spectra[channel];
          const row = (o * total + t) * DEEP * 2;
          for (let k = 0; k < DEEP; k++) {
            const [u, v] = [filter[row + 2 * k], filter[row + 2 * k + 1]];
            cr[k] += x[k] * u - y[k] * v;
            ci[k] += x[k] * v + y[k] * u;
          }
        }
        for (let k = 0; k < BINS; k++) {
          cr[k] += (a[k] - cr[k]) * KEEP;
          ci[k] += (b[k] - ci[k]) * KEEP;
        }
        return [cr, ci];
      });
      const [[lr, li], [rr, ri]] = clean;
      for (let k = 0; k < BINS; k++) {
        const j = (SIZE - k) % SIZE;
        re[k] = lr[k] - ri[k];
        im[k] = li[k] + rr[k];
        if (j !== k) {
          re[j] = lr[k] + ri[k];
          im[j] = rr[k] - li[k];
        }
      }
      fft.run(re, im, true);
      for (let i = 0; i < HOP; i++) {
        out[0][n * HOP + i] = tail[0][i] + re[i] * WINDOW[i];
        out[1][n * HOP + i] = tail[1][i] + im[i] * WINDOW[i];
        tail[0][i] = re[HOP + i] * WINDOW[HOP + i];
        tail[1][i] = im[HOP + i] * WINDOW[HOP + i];
      }
    }
    finished += count;
    const drop = Math.max(0, finished - WARM - ORDER - first);
    frames.splice(0, drop);
    first += drop;
    return out;
  };

  /** Az első ablak csak a jel elejét fedi, ezért a kimenet egy féllel később indul: azt levágjuk. */
  let skip = HOP;
  const trim = ([left, right]: Pcm): Pcm => {
    const from = Math.min(skip, left.length);
    skip -= from;
    const to = Math.min(left.length, from + received - sent);
    sent += Math.max(0, to - from);
    return [left.slice(from, to), right.slice(from, to)];
  };
  const take = async function* (block: Pcm): AsyncGenerator<Pcm, void, void> {
    for (let i = 0; i < block[0].length;) {
      const count = Math.min(HOP - filled, block[0].length - i);
      for (const ch of [0, 1] as const) held[ch].set(block[ch].subarray(i, i + count), HOP + filled);
      filled += count;
      i += count;
      if (filled < HOP) continue;
      analyze();
      for (const ch of [0, 1] as const) held[ch].copyWithin(0, HOP);
      filled = 0;
      if (first + frames.length - finished >= CHUNK + LATE) yield trim(await finish(CHUNK));
    }
  };
  for await (const block of input) {
    received += block[0].length;
    yield* take(block);
  }
  // A végén csenddel tolja ki a maradékot.
  yield* take(silence(HOP * (ORDER + 2)));
  const left = first + frames.length - finished;
  if (left > 0) yield trim(await finish(left));
}
