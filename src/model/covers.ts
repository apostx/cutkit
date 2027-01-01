import { compilePath, type PathPoint, type PathRun } from './path';
import { anchor, clipLength } from './timeline';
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
}

export function placeCovers(covers: readonly Cover[], clips: readonly Clip[]): PlacedCover[] {
  const total = clips.reduce((sum, c) => sum + clipLength(c), 0);
  return covers.flatMap(({ id, shape, fill, size, points, length, ...start }): PlacedCover[] => {
    const found = anchor(clips, start);
    const path = compilePath(points, clips, size);
    if (!found || found.missed >= length || path.length === 0) return [];
    return [{ id, shape, fill, size, from: found.at, to: Math.min(total, found.at + length), path }];
  });
}

/** Kitakart téglalap a képen, képpontban; a kerek alak ebbe írt ellipszis. Az arc álló, a rendszám fekvő. */
export function coverBox({ shape, size }: CoverLook, at: { x: number; y: number }, width: number, height: number) {
  const w = size * width;
  const h = w * (shape === 'round' ? 1.25 : 0.5);
  return { x: at.x * width - w / 2, y: at.y * height - h / 2, width: w, height: h };
}
