import { silencesToCut, type Range } from '../audio/silence';
import { weigh, type Sentence } from './importance';
import { findRetakes } from './retakes';
import { GENTLE_SPEEDS, totalDuration } from './timeline';
import { findFillers, wordCuts, type PlacedWord } from './transcript';
import type { Clip } from './types';

/** Az egymást fedő vagy összeérő részek egybe. */
export function union(ranges: readonly Range[]): Range[] {
  const out: Range[] = [];
  for (const { from, to } of [...ranges].sort((a, b) => a.from - b.from)) {
    const last = out[out.length - 1];
    if (last && from <= last.to + 0.02) last.to = Math.max(last.to, to);
    else out.push({ from, to });
  }
  return out;
}
const lengthOf = (ranges: readonly Range[]) => ranges.reduce((sum, { from, to }) => sum + to - from, 0);

/** Mit lehet kivenni a videóból, a legkevésbé hiányzótól a hiányzóbb felé. */
export interface Spare {
  /** Szünetek: az 1 másodpercnél hosszabbak, és a rövidebbek is. */
  long: Range[];
  short: Range[];
  hums: string[];
  retakes: { count: number; keys: string[] };
  /** Elhagyható mondatok, a legkevésbé fontos elöl. */
  sentences: Sentence[];
}

export function findSpare(placed: readonly PlacedWord[], silences: readonly Range[], clips: readonly Clip[]): Spare {
  const total = totalDuration(clips);
  const retakes = findRetakes(placed).filter(({ sure }) => sure);
  const again = new Set(retakes.flatMap(({ takes }) => takes.slice(0, -1).flatMap(({ first, last }) => placed.slice(first, last + 1).map(({ key }) => key))));
  return {
    long: silencesToCut(silences, 1, total), short: silencesToCut(silences, 0.6, total),
    hums: findFillers(placed).filter(({ hum }) => hum).flatMap(({ keys }) => keys),
    retakes: { count: retakes.length, keys: [...again] },
    sentences: weigh(placed.filter(({ key }) => !again.has(key))).filter((s) => s.weight !== null).sort((a, b) => a.weight! - b.weight!),
  };
}

export interface Choice {
  silence: 'none' | 'long' | 'short';
  hums: boolean;
  retakes: boolean;
  /** A kihagyott mondatok első szavának jele. */
  sentences: ReadonlySet<string>;
  speed: number;
}
export const NOTHING: Choice = { silence: 'none', hums: false, retakes: false, sentences: new Set(), speed: 1 };

/** A választásból a kivágandó részek. */
export function cutsFor(choice: Choice, spare: Spare, placed: readonly PlacedWord[], clips: readonly Clip[]): Range[] {
  const marked = new Set([
    ...(choice.hums ? spare.hums : []), ...(choice.retakes ? spare.retakes.keys : []),
    ...spare.sentences.filter(({ keys }) => choice.sentences.has(keys[0])).flatMap(({ keys }) => keys),
  ]);
  return union([...(choice.silence === 'none' ? [] : spare[choice.silence]), ...(marked.size ? wordCuts(placed, marked, clips) : [])]);
}

/** Ilyen hosszú lesz a videó. A finom gyorsítás csak azt érinti, amit nem állítottak külön. */
export const lengthAfter = (choice: Choice, cuts: readonly Range[], clips: readonly Clip[]) => (totalDuration(clips) - lengthOf(cuts)) / choice.speed;

/** Ennél nagyobb részt mondatokból nem ajánl magától: az már más videó volna. */
const MOST = 0.4;

/** A célhoz elég legkíméletesebb választás: előbb a szünetek, aztán a hibák, végül a legkevésbé fontos mondatok. */
export function planTarget(goal: number, spare: Spare, placed: readonly PlacedWord[], clips: readonly Clip[]): Choice {
  let choice = NOTHING;
  const fits = (next: Choice) => lengthAfter(next, cutsFor(next, spare, placed, clips), clips) <= goal + 0.5;
  if (fits(choice)) return choice;
  for (const step of [
    ...(spare.long.length ? [{ silence: 'long' }] : []), ...(spare.hums.length ? [{ hums: true }] : []), ...(spare.retakes.count ? [{ retakes: true }] : []), ...(spare.short.length > spare.long.length ? [{ silence: 'short' }] : []),
  ] as Partial<Choice>[]) {
    choice = { ...choice, ...step };
    if (fits(choice)) return choice;
  }
  // Ha egy kis gyorsítás is elég, az többet megtart a mondandóból.
  for (const speed of GENTLE_SPEEDS.slice(0, 2)) if (fits({ ...choice, speed })) return { ...choice, speed };
  const sentences = new Set<string>();
  let gone = 0;
  for (const s of spare.sentences) {
    gone += s.to - s.from;
    if (gone > MOST * totalDuration(clips)) break;
    sentences.add(s.keys[0]);
    if (fits({ ...choice, sentences })) return { ...choice, sentences };
  }
  const last = { ...choice, sentences };
  return { ...last, speed: GENTLE_SPEEDS.slice(0, 3).find((speed) => fits({ ...last, speed })) ?? GENTLE_SPEEDS[2] };
}
