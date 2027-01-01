import { clipLength, speedOf } from '../model/timeline';
import type { Segment } from '../model/types';
import type { View } from '../model/view';

/** Sztereó hangdarab: bal és jobb csatorna, egyforma hosszú. */
export type Pcm = [left: Float32Array<ArrayBuffer>, right: Float32Array<ArrayBuffer>];

/**
 * Hangfeldolgozó lépés. A `push` annyit ad vissza, amennyi már kész, a `flush` a maradékot;
 * összesen pontosan annyi minta jön ki, amennyi bement, elcsúszás nélkül.
 */
export interface Stage {
  push(block: Pcm): Pcm;
  flush(): Pcm;
}

/** Egy szakasz a kész videó idejében: a forrás [start, end) része az outStart ponttól szól. */
export interface PlacedSegment {
  sourceId: string;
  start: number;
  end: number;
  outStart: number;
  muted: boolean;
  /** Intró vagy outró: hangerőben igazodik, de a zajszűrés nem nyúl hozzá. */
  fixed?: boolean;
  /** Hányszoros sebességgel szól. */
  speed?: number;
  /** A hang ereje az eredetihez mérve. */
  gain?: number;
  /** Kimerevített kép: egyetlen kocka, végig. */
  freeze?: true;
  /** A kép igazítása; a hangot nem érinti. */
  view?: View;
  /** Kameraváltás: a hang az előzőből megszakítás nélkül folytatódik, `slip` másodperccel a kép előtt. */
  follows?: Segment['follows'];
  slip?: number;
  /** Ennyi ideig erősödik fel az elején, és halkul el a végén, másodpercben. Alapból egy hajszálnyi, kattanás ellen. */
  fadeIn?: number;
  fadeOut?: number;
}

/** Ennyi ideig tart a kész videóban. */
export const placedLength = (s: PlacedSegment) => (s.end - s.start) / speedOf(s);
/** A kész videó egy pontjához tartozó idő a felvételben. */
export const sourceTimeAt = (s: PlacedSegment, outTime: number) => s.start + (outTime - s.outStart) * speedOf(s);

export const silence = (frames: number): Pcm => [new Float32Array(frames), new Float32Array(frames)];
export const soundDuration = (sound: PlacedSegment[]) => {
  const last = sound[sound.length - 1];
  return last ? last.outStart + placedLength(last) : 0;
};

/** A szakaszok egymás után rakva, pontosan ott vágva, ahol kérték. */
export function placeSound(segments: readonly Segment[]): PlacedSegment[] {
  let outStart = 0;
  const half = (a?: Segment, b?: Segment) => (a && b?.dissolve ? Math.min(b.dissolve.length, clipLength(a), clipLength(b)) / 2 : 0);
  return segments.map((s, i) => {
    const [fadeIn, fadeOut] = [half(segments[i - 1], s), half(s, segments[i + 1])];
    const placed = { sourceId: s.sourceId, start: s.in, end: s.out, outStart, muted: s.muted, ...(s.fixed && { fixed: true }), ...(s.speed && { speed: s.speed }), ...(s.gain !== undefined && { gain: s.gain }), ...(s.freeze && { freeze: s.freeze }), ...(s.view && { view: s.view }), ...(s.follows && { follows: s.follows }), ...(s.slip && { slip: s.slip }), ...(fadeIn && { fadeIn }), ...(fadeOut && { fadeOut }) };
    outStart += clipLength(s);
    return placed;
  });
}

/** Csendek és bakik kereséséhez: az intró és az outró zenéje, meg a szándékosan felgyorsított részek ne számítsanak bele. */
export const speechOnly = (segments: readonly Segment[]) => segments.map((s) => (s.fixed || s.speed ? { ...s, muted: true } : s));

/** A hang [from, to) része, a nullától kezdve. */
export function sliceSound(sound: PlacedSegment[], from: number, to: number, outStart = 0): PlacedSegment[] {
  return sound.flatMap((s) => {
    const a = Math.max(from, s.outStart);
    const b = Math.min(to, s.outStart + placedLength(s));
    if (b - a < 1e-4) return [];
    const { fadeIn, fadeOut, ...rest } = s;
    const end = s.outStart + placedLength(s);
    return [{ ...rest, ...(fadeIn && a === s.outStart && { fadeIn }), ...(fadeOut && b === end && { fadeOut }), start: sourceTimeAt(s, a), end: sourceTimeAt(s, b), outStart: outStart + a - from }];
  });
}
