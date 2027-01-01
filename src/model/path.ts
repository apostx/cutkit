import { clipLength, speedOf } from './timeline';
import type { Clip } from './types';

/** Egy kézzel megadott hely a képen, a felvétel egy pillanatában. x és y a kép arányában, 0–1. */
export interface PathPoint {
  sourceId: string;
  time: number;
  x: number;
  y: number;
  /** Kitakarásnál: a folt mérete a beállítotthoz mérve, ha a követés szerint az is változik. */
  scale?: number;
}

/** Egy vágatlan jeleneten belüli mozgás, a kész videó idejében. */
export interface PathRun {
  from: number;
  to: number;
  points: PathSpot[];
}

export interface PathSpot {
  at: number;
  x: number;
  y: number;
  /** Kitakarásnál a folt szélessége, ha az is változik. */
  size?: number;
}

/** Az út a mostani vágás szerint; `size` megadásakor a folt mérete is vele van. Ahol egy jelenetben nincs pont, ott az előző (vagy a legelső) helyén áll. */
export function compilePath(points: readonly PathPoint[], clips: readonly Clip[], size?: number): PathRun[] {
  const runs: PathRun[] = [];
  let start = 0;
  let previous: Clip | null = null;
  for (const clip of clips) {
    const end = start + clipLength(clip);
    const inside = points.filter((p) => p.sourceId === clip.sourceId && p.time >= clip.in - 1e-3 && p.time < clip.out - 1e-3)
      .map((p) => ({ at: start + Math.max(0, p.time - clip.in) / speedOf(clip), x: p.x, y: p.y, ...(size !== undefined && { size: size * (p.scale ?? 1) }) }))
      .sort((a, b) => a.at - b.at);
    const run = runs[runs.length - 1];
    if (run && previous && previous.sourceId === clip.sourceId && Math.abs(previous.out - clip.in) < 1e-3) {
      run.to = end;
      run.points.push(...inside);
    } else {
      runs.push({ from: start, to: end, points: inside });
    }
    previous = clip;
    start = end;
  }
  const first = runs.find((run) => run.points.length)?.points[0];
  if (!first) return [];
  let last = first;
  for (const run of runs) {
    if (run.points.length === 0) run.points.push({ ...last, at: run.from });
    last = run.points[run.points.length - 1];
  }
  return runs;
}

/**
 * A mozgás sebessége egy pontnál. Az út két végén és a fordulóknál nulla; ahol ugyanarra megy tovább, ott nem áll meg,
 * de túl sem lendül a pontokon (Fritsch–Carlson).
 */
function slope(points: readonly PathSpot[], i: number, key: 'x' | 'y'): number {
  const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
  if (!a || !c) return 0;
  const [h, k] = [b.at - a.at, c.at - b.at];
  const [d, e] = [(b[key] - a[key]) / h, (c[key] - b[key]) / k];
  return d * e > 0 ? (3 * (h + k)) / ((2 * k + h) / d + (k + 2 * h) / e) : 0;
}

/** Hol tart az út egy adott pillanatban. `ease`: lágyan indul és áll meg, mint egy kameramozgás. */
export function pathAt(runs: readonly PathRun[], time: number, ease = false): { x: number; y: number; size?: number } | null {
  const run = runs.find((r) => time < r.to) ?? runs[runs.length - 1];
  if (!run) return null;
  const { points } = run;
  const next = points.findIndex((p) => p.at > time);
  if (next === 0) return points[0];
  if (next < 0) return points[points.length - 1];
  const [a, b] = [points[next - 1], points[next]];
  const length = b.at - a.at;
  const t = (time - a.at) / length;
  const size = a.size !== undefined && b.size !== undefined ? a.size + (b.size - a.size) * t : undefined;
  const value = (key: 'x' | 'y') => {
    if (!ease) return a[key] + (b[key] - a[key]) * t;
    const [p, q] = [slope(points, next - 1, key) * length, slope(points, next, key) * length];
    return a[key] * (1 + 2 * t) * (1 - t) ** 2 + p * t * (1 - t) ** 2 + b[key] * t * t * (3 - 2 * t) + q * t * t * (t - 1);
  };
  return { x: value('x'), y: value('y'), ...(size !== undefined && { size }) };
}

/** Az út a kész videó egy részletéhez, a részlet elejétől számolva. */
export const shiftPath = (runs: readonly PathRun[], by: number): PathRun[] =>
  runs.map((run) => ({ from: run.from - by, to: run.to - by, points: run.points.map((p) => ({ ...p, at: p.at - by })) }));

/** A követett pontok a régiek közé; amit a követés átfog, azt felváltja. */
export function mergePoints(points: readonly PathPoint[], followed: readonly PathPoint[]): PathPoint[] {
  if (followed.length === 0) return [...points];
  const [first, last] = [followed[0], followed[followed.length - 1]];
  return [...points.filter((p) => p.sourceId !== first.sourceId || p.time < first.time - 0.15 || p.time > last.time + 0.15), ...followed];
}

/** Új pont; ugyanannál a pillanatnál a régi helyére lép. */
export const setPoint = (points: readonly PathPoint[], point: PathPoint): PathPoint[] =>
  [...points.filter((p) => p.sourceId !== point.sourceId || Math.abs(p.time - point.time) > 0.15), point];
