import { pathAt, type PathRun } from './path';
import { anchor, clipLength, locate, newId } from './timeline';
import type { Clip, Source } from './types';

/** support.google.com/youtube/answer/15424877 */
export const LONGEST_SHORT = 180;
export const SHORT_RATIO = 9 / 16;

export type ShortFormat = 'shorts' | 'portrait' | 'square';
/** Hová készül: az arány a szélesség a magassághoz mérve, a `suffix` a fájl nevének vége. */
export const FORMATS: { id: ShortFormat; name: string; about: string; ratio: number; suffix: string }[] = [
  { id: 'shorts', name: '9:16', about: 'YouTube Shorts, TikTok, Reels', ratio: SHORT_RATIO, suffix: 'shorts' },
  { id: 'portrait', name: '4:5', about: 'Instagram-poszt, álló', ratio: 4 / 5, suffix: '4x5' },
  { id: 'square', name: '1:1', about: 'Négyzet: Instagram, Facebook', ratio: 1, suffix: 'negyzet' },
];

/** Álló kivágás: ezt a pontot követi a közepe, a kép szélességének arányában. */
export interface Crop {
  /** Nem vág le a képből: a teljes kép látszik, fölötte-alatta a saját elmosott mása. */
  fit?: boolean;
  x: number;
  /** Ha a keret mozog, ez az útja. */
  path?: PathRun[];
  /** A kivágott kép szélessége a magasságához mérve; ha nincs megadva, 9:16. */
  ratio?: number;
}

/** Ekkora részt vágunk ki a képből, a szélesség és magasság arányában. */
export function cropWindow(width: number, height: number, wanted = SHORT_RATIO): { width: number; height: number } {
  const ratio = width / height;
  return ratio > wanted ? { width: wanted / ratio, height: 1 } : { width: 1, height: ratio / wanted };
}

/** Hová kerüljön az ablak, ha a közepe a kép `center` pontjára esik? */
export function cropAround(center: number, windowWidth: number): number {
  return windowWidth >= 1 ? 0.5 : Math.min(1, Math.max(0, (center - windowWidth / 2) / (1 - windowWidth)));
}

/** Egy összegyűjtött részlet. A felvételhez kötjük, mint a címeket. */
export interface ShortMark {
  id: string;
  sourceId: string;
  time: number;
  length: number;
  /** A keret helye, ha nem mozog. */
  x: number;
}

export interface PlacedShort {
  id: string;
  from: number;
  to: number;
  x: number;
}

export function markShort(clips: readonly Clip[], from: number, to: number, x: number): ShortMark | null {
  const position = locate(clips, from);
  return position && { id: newId(), sourceId: clips[position.index].sourceId, time: position.sourceTime, length: to - from, x };
}

export function placeShorts(marks: readonly ShortMark[], clips: readonly Clip[]): PlacedShort[] {
  const total = clips.reduce((sum, c) => sum + clipLength(c), 0);
  return marks.flatMap((mark): PlacedShort[] => {
    const found = anchor(clips, mark);
    const to = found && Math.min(total, found.at + mark.length);
    return found && found.missed < mark.length && to! - found.at >= 1 ? [{ id: mark.id, from: found.at, to: to!, x: mark.x }] : [];
  }).sort((a, b) => a.from - b.from);
}

/** A keret helye egy adott pillanatban: 0 = a kép bal széle, 1 = a jobb. */
export const cropAt = ({ x, path }: Crop, time: number, windowWidth: number) =>
  cropAround((path && pathAt(path, time, true)?.x) ?? x, windowWidth);

export function shortSize(source: Source, ratio = SHORT_RATIO) {
  const width = Math.min(source.width, source.height) >= 1080 ? 1080 : 720;
  return { width, height: Math.round(width / ratio / 2) * 2 };
}
