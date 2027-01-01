import { compilePath, type PathPoint, type PathRun } from './path';
import { anchor, clipLength, clipStart, speedOf } from './timeline';
import type { Clip } from './types';

export type CoverShape = 'round' | 'square';
export type CoverFill = 'blur' | 'black';

/** Arc, rendszám vagy más részlet kitakarása. A helyét pontok adják meg, köztük magától mozog. */
export interface Cover {
  id: string;
  sourceId: string;
  time: number;
  length: number;
  shape: CoverShape;
  fill: CoverFill;
  /** A szélessége a kép szélességéhez mérve. */
  size: number;
  points: PathPoint[];
}

export type CoverLook = Pick<Cover, 'shape' | 'fill' | 'size'>;

export interface PlacedCover extends CoverLook {
  id: string;
  from: number;
  to: number;
  path: PathRun[];
  /** Ugyanez az ízelítőben; módosítani az eredetit kell. */
  copy?: true;
}

export function placeCovers(covers: readonly Cover[], clips: readonly Clip[]): PlacedCover[] {
  const total = clips.reduce((sum, c) => sum + clipLength(c), 0);
  const teasers = clips.flatMap((clip, i) => (clip.teaser ? [{ clip, from: clipStart(clips, i) }] : []));
  return covers.flatMap(({ id, shape, fill, size, points, length, ...start }): PlacedCover[] => {
    const found = anchor(clips, start);
    const path = compilePath(points, clips, size);
    if (path.length === 0) return [];
    const look = { id, shape, fill, size, path };
    return [
      ...(found && found.missed < length ? [{ ...look, from: found.at, to: Math.min(total, found.at + length) }] : []),
      // Amit el kellett takarni, az az ízelítőben se látsszon.
      ...teasers.flatMap(({ clip, from }) => {
        const [a, b] = [Math.max(clip.in, start.time), Math.min(clip.out, start.time + length * speedOf(clip))];
        return clip.sourceId === start.sourceId && b > a ? [{ ...look, copy: true as const, from: from + (a - clip.in) / speedOf(clip), to: from + (b - clip.in) / speedOf(clip) }] : [];
      }),
    ];
  });
}

/** Kitakart téglalap a képen, képpontban; a kerek alak ebbe írt ellipszis. Az arc álló, a rendszám fekvő. */
export function coverBox({ shape, size }: CoverLook, at: { x: number; y: number }, width: number, height: number) {
  const w = size * width;
  const h = w * (shape === 'round' ? 1.25 : 0.5);
  return { x: at.x * width - w / 2, y: at.y * height - h / 2, width: w, height: h };
}
