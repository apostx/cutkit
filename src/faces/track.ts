import type { Range } from '../audio/silence';
import type { Face } from './detector';

/** Hol van az arc egy pillanatban; minden a kép szélességének és magasságának arányában. */
export interface FacePoint {
  time: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Egy arc útja egy felvételen belül, amíg folyamatosan látszik. */
export interface Path extends Range {
  points: FacePoint[];
}

/** Ilyen biztos találattal kezdődik új út… */
const START = 0.7;
/** …és ennyivel már folytatható egy meglévő: félig elfordulva vagy elmosódva gyengébb a találat. */
export const FOLLOW = 0.35;
/** Ennyi ideig tűnhet el (pislogás, lehajtott fej, elé nyúló kéz), hogy még ugyanaz az út legyen. */
const LOST = 1;
/** Ennyi arcnyit mozdulhat két kép között, és másodpercenként ennyivel többet, ha közben nem láttuk. */
const STEP = 0.6;
const DRIFT = 1.2;
const GROWTH = 1.6;

export interface Live {
  points: FacePoint[];
  faces: Face[];
  /** Merre halad az utolsó képeken, másodpercenként. */
  speed: { x: number; y: number };
}

/** Merre és milyen gyorsan mozgott két pont között. */
const pace = (a: FacePoint, b: FacePoint) => ({ x: (b.x - a.x) / (b.time - a.time), y: (b.y - a.y) / (b.time - a.time) });

/** Képről képre összeköti a talált arcokat. `ratio` a kép szélessége a magasságához mérve. */
export class Tracker {
  private live: Live[] = [];
  private readonly done: Live[] = [];
  private readonly samples: { time: number; faces: readonly Face[] }[] = [];
  private readonly taken = new Set<Face>();

  constructor(private readonly ratio: number) {}

  /** Lehet-e ez ugyanaz az arc `wait` másodperccel később? Ha igen, mennyire valószínűtlen; különben null. */
  private cost(last: FacePoint, speed: { x: number; y: number }, face: Face, wait: number): number | null {
    const { ratio } = this;
    const size = (f: { width: number; height: number }) => Math.sqrt(f.width * ratio * f.height);
    // Eltűnés után nem tudjuk, merre ment tovább, ezért a lendülete gyorsan elfogy.
    const glide = Math.min(wait, 0.25);
    const [a, b] = [size(last), size(face)];
    const far = Math.hypot((face.x - last.x - speed.x * glide) * ratio, face.y - last.y - speed.y * glide) / Math.max(a, b);
    const growth = Math.max(a, b) / Math.min(a, b);
    return far < STEP + DRIFT * Math.max(0, wait - 0.15) && growth < GROWTH ? far + Math.log(growth) : null;
  }

  add(time: number, faces: readonly Face[]) {
    this.samples.push({ time, faces });
    const pairs: { track: Live; face: Face; cost: number }[] = [];
    for (const track of this.live) {
      const last = track.points[track.points.length - 1];
      for (const face of faces) {
        const cost = this.cost(last, track.speed, face, time - last.time);
        if (cost !== null) pairs.push({ track, face, cost });
      }
    }
    const used = new Set<Live | Face>();
    for (const { track, face } of pairs.sort((a, b) => a.cost - b.cost)) {
      if (used.has(track) || used.has(face)) continue;
      used.add(track).add(face);
      const last = track.points[track.points.length - 1];
      const wait = time - last.time;
      const blend = (old: number, now: number) => 0.5 * old + 0.5 * now;
      track.speed = { x: blend(track.speed.x, (face.x - last.x) / wait), y: blend(track.speed.y, (face.y - last.y) / wait) };
      this.extend(track, time, face);
    }
    for (const face of faces) {
      if (used.has(face) || face.score < START) continue;
      const track: Live = { points: [], faces: [], speed: { x: 0, y: 0 } };
      this.extend(track, time, face);
      this.live.push(track);
    }
    this.live = this.live.filter((track) => {
      const fresh = time - track.points[track.points.length - 1].time < LOST;
      if (!fresh) this.done.push(track);
      return fresh;
    });
  }

  private extend(track: Live, time: number, face: Face) {
    const { x, y, width, height } = face;
    track.points.push({ time, x, y, width, height });
    track.faces.push(face);
    this.taken.add(face);
  }

  /** A közeledő arc eleinte kicsi és bizonytalan: onnan, ahol már biztos, visszafelé is végigkövetjük. */
  private rewind(track: Live) {
    let at = this.samples.findIndex(({ time }) => time >= track.points[0].time) - 1;
    for (; at >= 0; at--) {
      const [first, second] = track.points;
      const { time, faces } = this.samples[at];
      const wait = first.time - time;
      if (wait >= LOST) return;
      const { x, y } = second ? pace(first, second) : { x: 0, y: 0 };
      const near = faces.flatMap((face) => {
        const cost = this.taken.has(face) ? null : this.cost(first, { x: -x, y: -y }, face, wait);
        return cost === null ? [] : [{ face, cost }];
      }).sort((a, b) => a.cost - b.cost)[0]?.face;
      if (!near) continue;
      this.taken.add(near);
      track.points.unshift({ time, x: near.x, y: near.y, width: near.width, height: near.height });
      track.faces.unshift(near);
    }
  }

  /** Az ebben a pillanatban látott arcok útjai. */
  current(time: number): readonly Live[] {
    return this.live.filter(({ points }) => points[points.length - 1].time === time);
  }

  /** Az egyszeri felvillanások többnyire tévedések, azok kimaradnak. */
  finish(): Live[] {
    const all = [...this.done, ...this.live].sort((a, b) => a.points[0].time - b.points[0].time);
    all.forEach((track) => this.rewind(track));
    return all.filter(({ points }) => points.length > 2);
  }
}

/** Elhagyja azokat a pontokat, amik nélkül az út alig változik: az arc méretének `slack` részénél kevesebbel. */
export function simplify(points: readonly FacePoint[], slack = 0.06): FacePoint[] {
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [from, to] = stack.pop()!;
    const [a, b] = [points[from], points[to]];
    let [worst, at] = [slack, -1];
    for (let i = from + 1; i < to; i++) {
      const p = points[i];
      const t = (p.time - a.time) / (b.time - a.time);
      const off = (key: 'x' | 'y' | 'width' | 'height') => Math.abs(a[key] + (b[key] - a[key]) * t - p[key]);
      const error = Math.max(off('x') / p.width, off('y') / p.height, off('width') / p.width, off('height') / p.height);
      if (error > worst) [worst, at] = [error, i];
    }
    if (at >= 0) {
      keep[at] = 1;
      stack.push([from, at], [at, to]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/** Hol jár az út egy adott pillanatban; az elején és a végén túl a szélső pontja. */
export function pointAt(points: readonly FacePoint[], time: number): FacePoint {
  let [low, high] = [0, points.length - 1];
  if (time <= points[0].time) return points[0];
  if (time >= points[high].time) return points[high];
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (points[middle].time <= time) low = middle;
    else high = middle;
  }
  const [a, b] = [points[low], points[high]];
  const t = (time - a.time) / (b.time - a.time);
  const mix = (key: 'x' | 'y' | 'width' | 'height') => a[key] + (b[key] - a[key]) * t;
  return { time, x: mix('x'), y: mix('y'), width: mix('width'), height: mix('height') };
}

/** Ennyivel előbb kezdődik és később ér véget a takarás, mint ahogy az arcot látjuk: addigra már fordul vagy beér a képbe. */
const HOLD = 0.5;
const COAST = 0.2;

/** Ennyi időn belül a szomszédos képek arcát is lefedi: félig takart vagy gyors arcnál a találat ugrál. */
const AROUND = 0.16;

/** Bővebb út a takaráshoz: minden pont a környezetében látott összes helyet magába foglalja. */
export const roomy = (points: readonly FacePoint[]): FacePoint[] => points.map(({ time }, i) => {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (p: FacePoint) => {
    left = Math.min(left, p.x - p.width / 2);
    right = Math.max(right, p.x + p.width / 2);
    top = Math.min(top, p.y - p.height / 2);
    bottom = Math.max(bottom, p.y + p.height / 2);
  };
  for (let k = i; k >= 0 && time - points[k].time <= AROUND; k--) add(points[k]);
  for (let k = i + 1; k < points.length && points[k].time - time <= AROUND; k++) add(points[k]);
  return { time, x: (left + right) / 2, y: (top + bottom) / 2, width: right - left, height: bottom - top };
});

/** Az út a takaráshoz: a két végén a lendületével továbbviszi. */
export function withEnds(points: readonly FacePoint[]): FacePoint[] {
  const [first, last] = [points[0], points[points.length - 1]];
  const coast = (from: FacePoint, { x, y }: { x: number; y: number }, by: number) => ({ ...from, x: from.x + x * by, y: from.y + y * by });
  const near = (list: readonly FacePoint[], from: FacePoint) => list.find((p) => Math.abs(p.time - from.time) > 0.1) ?? null;
  const [after, before] = [near(points, first), near([...points].reverse(), last)];
  const start = after ? coast(first, pace(first, after), -COAST) : first;
  const end = before ? coast(last, pace(before, last), COAST) : last;
  return [{ ...start, time: first.time - HOLD }, { ...start, time: first.time - COAST }, ...points, { ...end, time: last.time + COAST }, { ...end, time: last.time + HOLD }];
}

/** Az egész arcot fedő ellipszis szélessége a kép szélességéhez mérve; a magassága ennek 1,25-szöröse. */
export const coverSize = (p: Pick<FacePoint, 'width' | 'height'>, ratio: number) => 1.5 * Math.max(p.width, p.height / ratio / 1.25);
