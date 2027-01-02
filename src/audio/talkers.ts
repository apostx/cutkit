import type { OpenMedia } from '../media/open';
import { Fft } from './fft';
import { narrow } from './narrow';

/**
 * Melyik kamera elé ülő ember beszél? A hang az egyik mikrofonhoz előbb ér oda, mint a másikhoz, és ez az ezredmásodpercnyi
 * különbség beszélőnként más. A hangerővel ellentétben a telefonok automatikus szintszabályzása nem rontja el.
 */
const RATE = 16_000;
/** Ekkora darabokat hasonlítunk össze, ekkora lépésenként, mintában. */
const [WINDOW, HOP] = [8000, 1600];
const SIZE = 16_384;
/** Eddig keressük a késést, mindkét irányban. */
const REACH = 480;
/** A beszéd sávja, amiben a két mikrofon hangját összevetjük. */
const [LOW, HIGH] = [Math.ceil((300 * SIZE) / RATE), Math.floor((4000 * SIZE) / RATE)];
/** Ennyi egység bizonyíték kell a váltáshoz: így egy „aha” miatt nem vált kamerát. */
const SWITCH = 40;
/** Ennél rövidebb ideig nem mutatunk senkit. */
const SHORTEST = 1.5;

export interface Turn {
  /** Innentől, a felvétel idejében. */
  time: number;
  camera: 1 | 2;
}
/** `null`, ha nem lehet megkülönböztetni: egyformán messze ültek a két kamerától, vagy csak egy ember beszél. */
export type Talkers = Turn[] | null;

/** `count` minta a `start`-tól; egymás utáni, növekvő kérésekre. */
export type Reader = (start: number, count: number) => Promise<Float32Array>;

/** Folyamatos olvasás egy hangsávból, csúszó ablakkal: egy óra hang sem gyűlik össze a memóriában. */
export function trackReader(audio: NonNullable<OpenMedia['audio']>, from: number, duration: number): Reader {
  const stream = narrow(audio, from, from + duration, RATE);
  let [buffer, begin, end, done] = [new Float32Array(RATE * 4), 0, 0, false];
  return async (start, count) => {
    while (!done && end < start + count) {
      const next = await stream.next();
      if (next.done) {
        done = true;
        break;
      }
      const block = next.value;
      // Ami a kért rész előtt van, már nem kell; egy másodpercet azért megtartunk, mert a két óra csúszhat.
      const keep = Math.max(begin, Math.min(end, start - RATE));
      if (end - keep + block.length > buffer.length) {
        const larger = new Float32Array(2 * (end - keep + block.length));
        larger.set(buffer.subarray(keep - begin, end - begin));
        buffer = larger;
        begin = keep;
      } else if (end - begin + block.length > buffer.length) {
        buffer.copyWithin(0, keep - begin, end - begin);
        begin = keep;
      }
      buffer.set(block, end - begin);
      end += block.length;
    }
    const out = new Float32Array(count);
    const first = Math.max(start, begin);
    const last = Math.min(start + count, end);
    if (last > first) out.set(buffer.subarray(first - begin, last - begin), first - start);
    return out;
  };
}

export async function findTalkers(first: Reader, second: Reader, duration: number, onProgress: (ratio: number) => void = () => {}, signal?: AbortSignal): Promise<Talkers> {
  const count = Math.floor((duration * RATE - WINDOW) / HOP);
  if (count < 50) return null;
  const wide = 2 * REACH + 1;
  /** Ablakonként minden késés egyezése, tizenketted egységekben. */
  const match = new Int8Array(count * wide);
  const centers = new Int32Array(count);
  const levels = new Float32Array(count);
  const tops = new Int32Array(count);
  const heights = new Float32Array(count);
  const fft = new Fft(SIZE);
  const [re, im] = [new Float32Array(SIZE), new Float32Array(SIZE)];
  const shape = Float32Array.from({ length: WINDOW }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WINDOW - 1)));
  let center = 0;

  for (let n = 0; n < count; n++) {
    if (n % 50 === 0) {
      signal?.throwIfAborted();
      onProgress(n / count);
    }
    // Két kamera órája nem pontosan egyforma: hosszú felvételen a késés lassan elcsúszik, ezt követjük.
    if (n % 600 === 0 && n > 0) {
      const sure = Array.from({ length: Math.min(n, 1200) }, (_, i) => n - 1 - i).filter((i) => heights[i] > 7).map((i) => tops[i]).sort((a, b) => a - b);
      const middle = sure[sure.length >> 1];
      if (middle !== undefined && Math.abs(middle - center) > REACH / 6) center = middle;
    }
    centers[n] = center;
    const [a, b] = [await first(n * HOP, WINDOW), await second(n * HOP - center, WINDOW)];
    re.fill(0);
    im.fill(0);
    for (let i = 0; i < WINDOW; i++) {
      re[i] = a[i] * shape[i];
      im[i] = b[i] * shape[i];
    }
    // Két valós jel egy átalakítással: az egyik a valós, a másik a képzetes részben.
    fft.run(re, im);
    let [own, other] = [0, 0];
    const [gr, gi] = [new Float32Array(SIZE), new Float32Array(SIZE)];
    for (let k = LOW; k <= HIGH; k++) {
      const m = SIZE - k;
      const [ar, ai] = [(re[k] + re[m]) / 2, (im[k] - im[m]) / 2];
      const [br, bi] = [(im[k] + im[m]) / 2, (re[m] - re[k]) / 2];
      own += ar * ar + ai * ai;
      other += br * br + bi * bi;
      // Csak a fázis számít, a hangszín nem.
      const [x, y] = [ar * br + ai * bi, ai * br - ar * bi];
      const size = Math.hypot(x, y) + 1e-12;
      gr[k] = gr[m] = x / size;
      gi[k] = y / size;
      gi[m] = -y / size;
    }
    levels[n] = 10 * Math.log10(Math.max(own, other) + 1e-12);
    fft.run(gr, gi, true);
    let power = 0;
    for (let lag = -REACH; lag <= REACH; lag++) power += gr[(lag + SIZE) % SIZE] ** 2;
    const unit = 1 / (Math.sqrt(power / wide) + 1e-12);
    let top = 0;
    for (let lag = -REACH; lag <= REACH; lag++) {
      const value = gr[(lag + SIZE) % SIZE] * unit;
      match[n * wide + lag + REACH] = Math.max(-127, Math.min(127, Math.round(value * 12)));
      if (value > heights[n] || lag === -REACH) [heights[n], top] = [value, lag];
    }
    tops[n] = top + center;
  }

  // Ami ennél hangosabb, az beszéd. Ha nincs benne szünet, a leghalkabb rész is az, ezért a hangoshoz is mérünk.
  const sorted = Float32Array.from(levels).sort();
  const floor = Math.min(sorted[Math.floor(count / 10)] + 8, sorted[Math.floor(count * 0.9)] - 12);
  const found = twoDelays(tops, heights, levels.map((l) => l - floor));
  if (!found) return null;
  const { near, far, slope } = found;
  const at = (n: number, delay: number) => {
    const i = Math.min(wide - 2, Math.max(1, Math.round(delay + slope * n) - centers[n] + REACH)) + n * wide;
    return Math.max(match[i - 1], match[i], match[i + 1]) / 12;
  };
  const favors = Float32Array.from(levels, (l, n) => (l < floor - 2 ? 0 : Math.max(-6, Math.min(6, at(n, near) - at(n, far)))));
  return toTurns(steadyPath(favors), (n) => (n * HOP + WINDOW / 2) / RATE);
}

/**
 * A két leggyakoribb késés: az első kamerához közelebbi és a másodikhoz közelebbi beszélőé, mintában, és hogy ablakonként mennyit
 * csúszik a két óra. A jó csúszásnál a pontok két éles kupacba gyűlnek.
 */
export function twoDelays(tops: Int32Array, heights: Float32Array, loud: Float32Array): { near: number; far: number; slope: number } | null {
  const used = [...tops.keys()].filter((n) => loud[n] > 0 && heights[n] > 5);
  if (used.length < 30) return null;
  const count = tops.length;
  const half = 2 * REACH;
  let best: { score: number; slope: number; bins: Float32Array } | null = null;
  // 100 ppm egy ablaknyi lépésen; a lépésköz a felvétel felén legfeljebb háromnegyed mintányi hiba.
  const [most, step] = [100e-6 * HOP, 1.5 / count];
  for (let slope = -most; slope <= most; slope += step) {
    const counts = new Float32Array(2 * half + 1);
    for (const n of used) {
      const bin = Math.round(tops[n] - slope * n) + half;
      if (bin >= 0 && bin < counts.length) counts[bin] += heights[n] - 4;
    }
    const bins = counts.map((v, i) => v + ((counts[i - 1] ?? 0) + (counts[i + 1] ?? 0)) / 2);
    const top = [0, 0, 0];
    for (const v of bins) if (v > top[2]) top.splice(0, 3, ...[...top, v].sort((a, b) => b - a).slice(0, 3));
    const score = top[0] + top[1] + top[2];
    if (!best || score > best.score) best = { score, slope, bins };
  }
  const { bins, slope } = best!;
  const main = bins.reduce((top, v, i) => (v > bins[top] ? i : top), 0);
  let second = -1;
  bins.forEach((v, i) => { if (Math.abs(i - main) > 4 && (second < 0 || v > bins[second])) second = i; });
  // Ha csak egy kupac van, nincs mit megkülönböztetni; 12 ms-nél (4 m útkülönbségnél) több pedig már visszhang vagy véletlen.
  if (bins[second] < 0.12 * bins[main] || Math.abs(second - main) > 0.012 * RATE) return null;
  const [a, b] = [main - half, second - half];
  return { near: Math.min(a, b), far: Math.max(a, b), slope };
}

/** Ablakonként az 1. vagy a 2. beszélő, úgy, hogy csak elég bizonyítékra vált. Az egész felvételt egyszerre nézi, ezért a váltás nem késik. */
export function steadyPath(favors: Float32Array): (1 | 2)[] {
  const from = new Uint8Array(2 * favors.length);
  let [one, two] = [0, 0];
  favors.forEach((x, n) => {
    const [stay, jump] = [one, two];
    from[2 * n] = jump - SWITCH > stay ? 1 : 0;
    from[2 * n + 1] = stay - SWITCH > jump ? 0 : 1;
    one = Math.max(stay, jump - SWITCH) + x;
    two = Math.max(jump, stay - SWITCH) - x;
  });
  const path: (1 | 2)[] = new Array(favors.length);
  let state = one >= two ? 0 : 1;
  for (let n = favors.length - 1; n >= 0; n--) {
    path[n] = state === 0 ? 1 : 2;
    state = from[2 * n + state];
  }
  return path;
}

function toTurns(path: readonly (1 | 2)[], timeOf: (n: number) => number): Turn[] {
  const turns: Turn[] = [];
  path.forEach((camera, n) => { if (turns[turns.length - 1]?.camera !== camera) turns.push({ time: turns.length ? timeOf(n) : 0, camera }); });
  for (let i = 1; i < turns.length - 1;) {
    // A túl rövid váltás kimarad: az előtte és az utána látszó ugyanaz.
    if (turns[i + 1].time - turns[i].time < SHORTEST) turns.splice(i, 2);
    else i++;
  }
  return turns;
}
