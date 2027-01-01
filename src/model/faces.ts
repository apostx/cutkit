import type { Range } from '../audio/silence';
import { coverSize, pointAt, withEnds, type FacePoint } from '../faces/track';
import type { CoverFill, PlacedCover } from './covers';
import type { PathRun, PathSpot } from './path';
import { clipLength, speedOf } from './timeline';
import type { Clip, Segment } from './types';
import { throughView, type View } from './view';

/** Egy arc útja a felvételen, a felvétel idejében. */
export interface FaceTrack extends Range {
  sourceId: string;
  person: string;
  points: FacePoint[];
}

export interface Person {
  id: string;
  /** Kis arckép (data: URL), hogy választani lehessen. */
  picture: string;
}

/** A felvételeken talált arcok. Nem szerkesztés, ezért a visszavonás nem nyúl hozzá. */
export interface FaceMap {
  tracks: FaceTrack[];
  people: Person[];
  /** A felvételek már átnézett részei. */
  seen: (Range & { sourceId: string })[];
}

export const NO_FACES: FaceMap = { tracks: [], people: [], seen: [] };

/** A `done` által le nem fedett részek; a `crumb`-nál rövidebb maradék nem számít. */
export function uncovered<T extends Segment>(segments: readonly T[], done: FaceMap['seen'], crumb: number): T[] {
  return segments.flatMap((segment) => {
    let left: Range[] = [{ from: segment.in, to: segment.out }];
    for (const part of done) {
      if (part.sourceId !== segment.sourceId) continue;
      left = left.flatMap(({ from, to }) => [{ from, to: Math.min(to, part.from) }, { from: Math.max(from, part.to), to }].filter((r) => r.to > r.from));
    }
    return left.filter((r) => r.to - r.from > crumb).map((r) => ({ ...segment, in: r.from, out: r.to }));
  });
}

/** Vágatlan szakaszok a kész videóban, és hogy melyik pillanatuk a felvétel melyik pillanata. */
function shots(clips: readonly Clip[]) {
  const out: { sourceId: string; from: number; to: number; parts: { at: number; in: number; out: number; speed: number; view: View | undefined }[] }[] = [];
  let start = 0;
  let previous: Clip | null = null;
  for (const clip of clips) {
    const end = start + clipLength(clip);
    const part = { at: start, in: clip.in, out: clip.out, speed: speedOf(clip), view: clip.view };
    if (previous && previous.sourceId === clip.sourceId && Math.abs(previous.out - clip.in) < 1e-3) {
      const last = out[out.length - 1];
      last.to = end;
      last.parts.push(part);
    } else {
      out.push({ sourceId: clip.sourceId, from: start, to: end, parts: [part] });
    }
    previous = clip;
    start = end;
  }
  return out;
}

const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1] ?? 0;
/** Kit kövessen, ha nem választottak: a nagyobb és a tovább látszó arcot. */
const weight = ({ points, from, to }: FaceTrack) => median(points.map((p) => p.width * p.height)) * (1 + Math.min(10, to - from) / 10);

/** Ennyi másodpercenként számoljuk a kamera helyét. */
const STEP = 1 / 8;
/** A kép közepétől ekkora részt mozoghat az arc a kivágott képen belül, mielőtt a kamera elindul. */
const SLACK = 0.16;
/** Ennyi idő alatt lágyul el egy mozdulat, másodperc. */
const SOFT = 0.45;

/** Nyugodt kameramozgás: áll, amíg az arc a tűrésen belül van, és előre látja, merre kell indulnia. */
function calm(wanted: readonly number[], slack: number): number[] {
  const hold = (list: readonly number[]) => {
    // Az első pár pillanat közepéről indul, nem az első képről.
    let at = median([...list.slice(0, Math.round(1 / STEP))]);
    return list.map((x) => (at = Math.min(x + slack, Math.max(x - slack, at))));
  };
  const there = hold(wanted);
  const back = hold([...wanted].reverse()).reverse();
  const middle = there.map((x, i) => (x + back[i]) / 2);
  const reach = Math.ceil((2.5 * SOFT) / STEP);
  return middle.map((_, i) => {
    let [sum, total] = [0, 0];
    for (let k = -reach; k <= reach; k++) {
      const w = Math.exp(-0.5 * ((k * STEP) / SOFT) ** 2);
      sum += w * middle[Math.min(middle.length - 1, Math.max(0, i + k))];
      total += w;
    }
    return sum / total;
  });
}

/** A kamera útja, ami az arcot követi. `window` a kivágott rész szélessége a képéhez mérve; `picks` akiket előnyben részesít. */
export function followFaces({ tracks }: FaceMap, clips: readonly Clip[], picks: readonly string[], window: number, ratio = 16 / 9): PathRun[] {
  const ranked = tracks.map((track) => ({ track, rank: (picks.includes(track.person) ? 1e3 * (picks.length - picks.indexOf(track.person)) : 0) + weight(track) })).sort((a, b) => b.rank - a.rank);
  const runs = shots(clips).map(({ sourceId, from, to, parts }): PathRun => {
    const own = ranked.filter(({ track }) => track.sourceId === sourceId).map(({ track }) => track);
    const count = Math.max(2, Math.ceil((to - from) / STEP) + 1);
    const times = Array.from({ length: count }, (_, i) => from + ((to - from) * i) / (count - 1));
    const seen = times.map((time) => {
      const part = parts.filter((p) => p.at <= time + 1e-6).pop() ?? parts[0];
      const at = Math.min(part.out, part.in + (time - part.at) * part.speed);
      const track = own.find((t) => at >= t.from - STEP && at <= t.to + STEP);
      if (!track) return null;
      const { x, y } = pointAt(track.points, at);
      return throughView(part.view, x, y, ratio, 1).x;
    });
    const first = seen.find((x) => x !== null);
    if (first === undefined || first === null) return { from, to, points: [] };
    let last = first;
    const wanted = seen.map((x) => (last = x ?? last));
    const path = calm(wanted, SLACK * window);
    return { from, to, points: thin(times.map((at, i) => ({ at, x: path[i], y: 0.5 })), 0.006 * window) };
  });
  // Ahol nincs arc, ott marad, ahol az előző jelenetben volt.
  const start = runs.find((run) => run.points.length)?.points[0];
  if (!start) return [];
  let last = start;
  for (const run of runs) {
    if (run.points.length === 0) run.points.push({ ...last, at: run.from });
    last = run.points[run.points.length - 1];
  }
  return runs;
}

/** Egy követett tárgyhoz igazított, nyugodt keret; a pontok és az eredmény is a felvétel idejében, `window` a keret szélessége. */
export function steady(points: readonly { time: number; x: number }[], window: number): { time: number; x: number }[] {
  const [first, last] = [points[0], points[points.length - 1]];
  if (!first || last.time - first.time < STEP) return [...points];
  const count = Math.max(2, Math.ceil((last.time - first.time) / STEP) + 1);
  const times = Array.from({ length: count }, (_, i) => first.time + ((last.time - first.time) * i) / (count - 1));
  let next = 1;
  const wanted = times.map((time) => {
    while (next < points.length - 1 && points[next].time < time) next++;
    const [a, b] = [points[next - 1], points[next]];
    return a.x + (b.x - a.x) * Math.min(1, Math.max(0, (time - a.time) / (b.time - a.time)));
  });
  const path = calm(wanted, SLACK * window);
  return thin(times.map((at, i) => ({ at, x: path[i], y: 0.5 })), 0.006 * window).map(({ at, x }) => ({ time: at, x }));
}

type Spot = PathSpot;

/** Kevesebb pont, ugyanaz az út. */
function thin(points: readonly Spot[], slack: number): Spot[] {
  const [first, last] = [points[0], points[points.length - 1]];
  let [worst, at] = [slack, -1];
  for (let i = 1; i < points.length - 1; i++) {
    const t = (points[i].at - first.at) / (last.at - first.at);
    const error = Math.abs(first.x + (last.x - first.x) * t - points[i].x);
    if (error > worst) [worst, at] = [error, i];
  }
  return at < 0 ? [first, last] : [...thin(points.slice(0, at + 1), slack).slice(0, -1), ...thin(points.slice(at), slack)];
}

export interface HideFaces {
  fill: CoverFill;
  /** Akiket nem kell kitakarni. */
  keep: string[];
}

/** Ezzel a jellel kerülnek az idősávra. */
export const FACES_ID = 'arcok';

/** Az arcokat követő takarások a mostani vágás szerint. `ratio` a felvétel szélessége a magasságához mérve. */
export function coverFaces({ tracks }: FaceMap, clips: readonly Clip[], { fill, keep }: HideFaces, ratio: (sourceId: string) => number): PlacedCover[] {
  const out: PlacedCover[] = [];
  const hidden = tracks.filter((track) => !keep.includes(track.person)).map((track) => ({ sourceId: track.sourceId, points: withEnds(track.points) }));
  let start = 0;
  for (const clip of clips) {
    const speed = speedOf(clip);
    const at = (time: number) => start + (time - clip.in) / speed;
    for (const { sourceId, points } of hidden) {
      const [first, last] = [points[0].time, points[points.length - 1].time];
      if (sourceId !== clip.sourceId || last <= clip.in || first >= clip.out) continue;
      const [from, to] = [Math.max(first, clip.in), Math.min(last, clip.out)];
      const inside = [pointAt(points, from), ...points.filter((p) => p.time > from && p.time < to), pointAt(points, to)];
      const shape = ratio(sourceId);
      const spots = inside.map((p, i) => ({ at: at(i === 0 ? from : i === inside.length - 1 ? to : p.time), x: p.x, y: p.y, size: coverSize(p, shape) }));
      out.push({ id: FACES_ID, shape: 'round', fill, size: spots[0].size, from: at(from), to: at(to), path: [{ from: at(from), to: at(to), points: spots }] });
    }
    start += clipLength(clip);
  }
  return out;
}

/** Kinek az arca van a kép adott pontján? */
export function faceAt({ tracks }: FaceMap, sourceId: string, time: number, x: number, y: number): string | null {
  const near = tracks.flatMap((track) => {
    if (track.sourceId !== sourceId || time < track.from - 0.3 || time > track.to + 0.3) return [];
    const p = pointAt(track.points, time);
    const far = Math.hypot((x - p.x) / p.width, (y - p.y) / p.height);
    return far < 1 ? [{ person: track.person, far }] : [];
  }).sort((a, b) => a.far - b.far)[0];
  return near?.person ?? null;
}

/** Az emberek, a legtöbbet látszóval kezdve, és hogy hány másodpercig vannak képen a mostani vágásban. */
export function peopleIn({ tracks, people }: FaceMap, clips: readonly Clip[]): (Person & { seconds: number })[] {
  return people.map((person) => ({
    ...person,
    seconds: tracks.filter((t) => t.person === person.id).reduce((sum, t) => sum + clips.reduce((all, c) => (
      c.sourceId === t.sourceId ? all + Math.max(0, Math.min(c.out, t.to) - Math.max(c.in, t.from)) / speedOf(c) : all), 0), 0),
  })).filter(({ seconds }) => seconds > 0).sort((a, b) => b.seconds - a.seconds);
}
