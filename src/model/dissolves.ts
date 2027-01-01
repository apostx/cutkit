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
  kind: Dissolve['kind'];
  /** Az átmenet első vagy második fele. */
  half: 0 | 1;
  /** Ami közben alatta megy: a mozgó átmeneteknél ezt is el kell tolni. */
  base: { sourceId: string; start: number; speed: number };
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
      const { kind } = clip.dissolve;
      out.push(
        { from: cut - half, to: cut, sourceId: black ? null : clip.sourceId, start: clip.in - half * b, speed: b, fade: [0, top], coverAt: cut + 0.01, kind, half: 0, base: { sourceId: before.sourceId, start: before.out - half * a, speed: a } },
        { from: cut, to: cut + half, sourceId: black ? null : before.sourceId, start: before.out, speed: a, fade: [top, 0], coverAt: cut - 0.01, kind, half: 1, base: { sourceId: clip.sourceId, start: clip.in, speed: b } },
      );
    }
    cut += clipLength(clip);
  });
  return out;
}

export const ghostAlpha = ({ from, to, fade: [a, b] }: Pick<Ghost, 'from' | 'to' | 'fade'>, time: number) => a + ((b - a) * (time - from)) / (to - from);

/** Hol és mekkorában látszik egy kép: eltolás a szélesség arányában, és nagyítás a közepe körül. */
export interface Shift {
  x: number;
  scale: number;
}
const STILL: Shift = { x: 0, scale: 1 };
export const isMoving = ({ kind }: Pick<Ghost, 'kind'>) => kind !== 'cross' && kind !== 'black';

export interface GhostMotion {
  alpha: number;
  /** A fölé kerülő kép. */
  ghost: Shift;
  /** Ami alatta megy. */
  base: Shift;
  /** Vízszintes elmosódás, a szélesség arányában. */
  blur: number;
}

/** Az átmenet egy pillanata: a lejátszó és a mentés is ebből rajzol. */
export function ghostMotion(item: Pick<Ghost, 'from' | 'to' | 'fade' | 'kind' | 'half'>, time: number): GhostMotion {
  const { from, to, kind, half } = item;
  if (!isMoving(item)) return { alpha: ghostAlpha(item, time), ghost: STILL, base: STILL, blur: 0 };
  const p = Math.min(1, Math.max(0, (half + (time - from) / (to - from)) / 2));
  if (kind === 'zoom') {
    const e = p * p * (3 - 2 * p);
    // A távozó kép közelebb jön és elhalványul, alatta nyugodtan vár a következő.
    const leaving = { x: 0, scale: 1 + 0.8 * p * p };
    return half === 0 ? { alpha: e, ghost: STILL, base: leaving, blur: 0 } : { alpha: 1 - e, ghost: leaving, base: STILL, blur: 0 };
  }
  const power = kind === 'whip' ? 4 : 2.5;
  const e = p < 0.5 ? (2 * p) ** power / 2 : 1 - (2 - 2 * p) ** power / 2;
  const speed = power * (p < 0.5 ? 2 * p : 2 - 2 * p) ** (power - 1);
  const [leaving, arriving] = [{ x: -e, scale: 1 }, { x: 1 - e, scale: 1 }];
  const blur = kind === 'whip' ? 0.045 * speed : 0;
  return half === 0 ? { alpha: 1, ghost: arriving, base: leaving, blur } : { alpha: 1, ghost: leaving, base: arriving, blur };
}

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
