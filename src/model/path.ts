import { clipLength, speedOf } from './timeline';
import type { Clip } from './types';

/** Egy kézzel megadott hely a képen, a felvétel egy pillanatában. x és y a kép arányában, 0–1. */
export interface PathPoint {
  sourceId: string;
  time: number;
  x: number;
  y: number;
}

/** Egy vágatlan jeleneten belüli mozgás, a kész videó idejében. */
export interface PathRun {
  from: number;
  to: number;
  points: { at: number; x: number; y: number }[];
}

/** Az út a mostani vágás szerint. Ahol egy jelenetben nincs pont, ott az előző (vagy a legelső) helyén áll. */
export function compilePath(points: readonly PathPoint[], clips: readonly Clip[]): PathRun[] {
  const runs: PathRun[] = [];
  let start = 0;
  let previous: Clip | null = null;
  for (const clip of clips) {
    const end = start + clipLength(clip);
    const inside = points.filter((p) => p.sourceId === clip.sourceId && p.time >= clip.in - 1e-3 && p.time < clip.out - 1e-3)
      .map((p) => ({ at: start + Math.max(0, p.time - clip.in) / speedOf(clip), x: p.x, y: p.y }))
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

/** Hol tart az út egy adott pillanatban. `ease`: lágyan indul és áll meg, mint egy kameramozgás. */
export function pathAt(runs: readonly PathRun[], time: number, ease = false): { x: number; y: number } | null {
  const run = runs.find((r) => time < r.to) ?? runs[runs.length - 1];
  if (!run) return null;
  const next = run.points.findIndex((p) => p.at > time);
  if (next === 0) return run.points[0];
  if (next < 0) return run.points[run.points.length - 1];
  const [a, b] = [run.points[next - 1], run.points[next]];
  const t = (time - a.at) / (b.at - a.at);
  const k = ease ? t * t * (3 - 2 * t) : t;
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

/** Az út a kész videó egy részletéhez, a részlet elejétől számolva. */
export const shiftPath = (runs: readonly PathRun[], by: number): PathRun[] =>
  runs.map((run) => ({ from: run.from - by, to: run.to - by, points: run.points.map((p) => ({ ...p, at: p.at - by })) }));

/** Új pont; ugyanannál a pillanatnál a régi helyére lép. */
export const setPoint = (points: readonly PathPoint[], point: PathPoint): PathPoint[] =>
  [...points.filter((p) => p.sourceId !== point.sourceId || Math.abs(p.time - point.time) > 0.15), point];
