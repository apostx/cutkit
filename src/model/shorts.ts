import type { Source } from './types';

/** support.google.com/youtube/answer/15424877 */
export const LONGEST_SHORT = 180;
export const SHORT_RATIO = 9 / 16;

/** Álló kivágás helye: 0 = a kép bal széle, 1 = a jobb. */
export interface Crop {
  x: number;
}

/** Ekkora részt vágunk ki a képből, a szélesség és magasság arányában. */
export function cropWindow(width: number, height: number): { width: number; height: number } {
  const ratio = width / height;
  return ratio > SHORT_RATIO ? { width: SHORT_RATIO / ratio, height: 1 } : { width: 1, height: ratio / SHORT_RATIO };
}

/** Hová kerüljön az ablak, ha a közepe a kép `center` pontjára esik? */
export function cropAround(center: number, windowWidth: number): number {
  return windowWidth >= 1 ? 0.5 : Math.min(1, Math.max(0, (center - windowWidth / 2) / (1 - windowWidth)));
}

export const shortSize = (source: Source) =>
  Math.min(source.width, source.height) >= 1080 ? { width: 1080, height: 1920 } : { width: 720, height: 1280 };
