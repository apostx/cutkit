import { clipLength, speedOf } from './timeline';
import type { Clip, Dissolve, Segment } from './types';

export const DISSOLVE_LENGTHS = [0.5, 1];

/**
 * Egy átúszás fele. Az idősáv hossza nem változik: a vágás előtt a következő jelenet eleje dereng fel, utána az előző vége
 * halványul el, mindkettő a levágott részéből. Ahol nincs több felvétel, az utolsó kocka áll ki.
 */
export interface Ghost {
  from: number;
  to: number;
  /** Null: feketén át. */
  sourceId: string | null;
  /** A felvételnek ez a pontja látszik a `from` pillanatban. */
  start: number;
  speed: number;
  /** Átlátszóság az elején és a végén, 0–1. */
  fade: [number, number];
  /** Az ehhez a pillanathoz tartozó kitakarások kerülnek rá. */
  coverAt: number;
}

/** A két szomszédos darab hosszába is bele kell férnie. */
const fits = (dissolve: Dissolve, a: Segment, b: Segment) => Math.min(dissolve.length, clipLength(a), clipLength(b));

export function placeDissolves(clips: readonly Segment[]): Ghost[] {
  const out: Ghost[] = [];
  let cut = 0;
  clips.forEach((clip, i) => {
    const before = clips[i - 1];
    if (before && clip.dissolve) {
      const half = fits(clip.dissolve, before, clip) / 2;
      const black = clip.dissolve.kind === 'black';
      const [a, b] = [speedOf(before), speedOf(clip)];
      const top = black ? 1 : 0.5;
      out.push(
        { from: cut - half, to: cut, sourceId: black ? null : clip.sourceId, start: clip.in - half * b, speed: b, fade: [0, top], coverAt: cut + 0.01 },
        { from: cut, to: cut + half, sourceId: black ? null : before.sourceId, start: before.out, speed: a, fade: [top, 0], coverAt: cut - 0.01 },
      );
    }
    cut += clipLength(clip);
  });
  return out;
}

export const ghostAlpha = ({ from, to, fade: [a, b] }: Pick<Ghost, 'from' | 'to' | 'fade'>, time: number) => a + ((b - a) * (time - from)) / (to - from);

/** Átúszás beállítása az `index` darab elejére, vagy minden vágásra; null = törlés. */
export const setDissolve = (clips: readonly Clip[], index: number | 'all', dissolve: Dissolve | null): Clip[] => clips.map((clip, i) => {
  if (i === 0 || (index !== 'all' && i !== index)) return clip;
  const { dissolve: _, ...rest } = clip;
  return dissolve ? { ...rest, dissolve } : rest;
});

/** A lejátszófejhez legközelebbi vágás: annak a darabnak a sorszáma, ami utána jön. */
export function nearestCut(clips: readonly Clip[], time: number): number {
  let best = 1;
  let distance = Infinity;
  let start = 0;
  clips.forEach((clip, i) => {
    if (i > 0 && Math.abs(start - time) < distance) [best, distance] = [i, Math.abs(start - time)];
    start += clipLength(clip);
  });
  return best;
}
