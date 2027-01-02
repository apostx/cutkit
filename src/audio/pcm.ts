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
  /** Átnyúló hang: ennyivel előbb kezdődik, illetve ennyivel tovább tart, mint a képe. Hangoláskor a `withBridges` oldja fel. */
  lead?: number;
  tail?: number;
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
    const [fadeIn, fadeOut] = [Math.max(half(segments[i - 1], s), s.fadeIn ?? 0), Math.max(half(s, segments[i + 1]), s.fadeOut ?? 0)].map((f) => Math.min(f, clipLength(s)));
    const placed = { sourceId: s.sourceId, start: s.in, end: s.out, outStart, muted: s.muted, ...(s.fixed && { fixed: true }), ...(s.speed && { speed: s.speed }), ...(s.gain !== undefined && { gain: s.gain }), ...(s.freeze && { freeze: s.freeze }), ...(s.view && { view: s.view }), ...(s.follows && { follows: s.follows }), ...(s.slip && { slip: s.slip }), ...(fadeIn && { fadeIn }), ...(fadeOut && { fadeOut }), ...(s.lead && { lead: s.lead }), ...(s.tail && { tail: s.tail }) };
    outStart += clipLength(s);
    return placed;
  });
}

/** Az átnyúló hang ennyi idő alatt vált, hogy a két helyszín zaja ne ugorjon. */
const BRIDGE_FADE = 0.08;

/** Hány másodperccel a vágás előtt (pozitív) vagy után (negatív) vált át a hang a két darab között. */
export function bridgeOf(a: Pick<PlacedSegment, 'muted' | 'tail'> & { length: number }, b: Pick<PlacedSegment, 'muted' | 'lead' | 'start' | 'speed'> & { length: number }): number {
  // A másik darab hangjának legalább a fele megmarad.
  const ahead = b.lead && !b.muted ? Math.min(b.lead, b.start / speedOf(b), a.length / 2) : 0;
  if (ahead > 0.01) return ahead;
  const behind = a.tail && !a.muted ? Math.min(a.tail, b.length / 2) : 0;
  return behind > 0.01 ? -behind : 0;
}

/** A hang szakaszai az átnyúlásokkal: a kép vágásai a helyükön maradnak, csak a hang vált előbb vagy később. */
export function withBridges(sound: readonly PlacedSegment[]): PlacedSegment[] {
  const out = sound.map(({ lead: _, tail: _t, ...s }): PlacedSegment => s);
  for (let i = 1; i < sound.length; i++) {
    const shift = bridgeOf({ ...sound[i - 1], length: placedLength(sound[i - 1]) }, { ...sound[i], length: placedLength(sound[i]) });
    if (!shift) continue;
    const [a, b] = [out[i - 1], out[i]];
    Object.assign(a, { end: a.end - shift * speedOf(a), fadeOut: Math.max(sound[i - 1].fadeOut ?? 0, BRIDGE_FADE) });
    Object.assign(b, { start: b.start - shift * speedOf(b), outStart: b.outStart - shift, fadeIn: Math.max(sound[i].fadeIn ?? 0, BRIDGE_FADE) });
  }
  return out;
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
