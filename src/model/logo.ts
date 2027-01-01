import type { InsertPlace } from './inserts';
import { clipLength } from './timeline';
import type { Clip } from './types';

/** Állandó logó vagy vízjel a videó sarkában. */
export interface Logo {
  mediaId: string;
  place: Exclude<InsertPlace, 'full' | 'free'>;
  /** A szélessége a kép rövidebb oldalához mérve. */
  size: number;
  opacity: number;
}

export type PlacedLogo = Logo & { range: { from: number; to: number } };

/** Az intró és az outró saját képe, oda nem kell. */
export function logoRange(clips: readonly Clip[]): { from: number; to: number } | null {
  let from: number | null = null;
  let to = 0;
  let start = 0;
  for (const clip of clips) {
    const end = start + clipLength(clip);
    if (!clip.fixed) {
      from ??= start;
      to = end;
    }
    start = end;
  }
  return from === null ? null : { from, to };
}
