import type { Range } from '../audio/silence';
import { anchor, clipLength, locate, newId, speedOf, totalDuration } from './timeline';
import type { Clip, Segment } from './types';

/** Névtábla: alul, egy kisebb második sorral. Nagy cím: középen. */
export type TitleStyle = 'name' | 'big';

export interface TitleLook {
  style: TitleStyle;
  text: string;
  /** A névtábla második sora. */
  sub: string;
  color: string;
}

/** Szöveg a képen. A felvétel idejéhez kötjük, így későbbi vágások után is a jelenetnél marad. */
export interface Title extends TitleLook {
  id: string;
  sourceId: string;
  time: number;
  /** Ennyi ideig látszik a kész videóban. */
  length: number;
}

export interface PlacedTitle {
  from: number;
  to: number;
  title: Title;
}

export const TITLE_COLORS = [['#ffffff', 'Fehér'], ['#ffd23f', 'Sárga'], ['#ff5a36', 'Piros'], ['#2fc7a1', 'Zöld'], ['#4aa8ff', 'Kék']] as const;
export const DEFAULT_COLOR: Record<TitleStyle, string> = { name: '#ff5a36', big: '#ffffff' };
export const TITLE_LENGTHS = [3, 5, 8];

/** Ennél rövidebb időre nem villantjuk fel. */
const SHORTEST = 0.3;
const FADE_IN = 0.35;
const FADE_OUT = 0.3;

/** Új cím a lejátszófejnél; a videó legvégén kicsit előrébb, hogy legyen ideje látszani. */
export function titleAt(clips: readonly Clip[], time: number, look: TitleLook, length: number): Title | null {
  const position = locate(clips, Math.min(time, Math.max(0, totalDuration(clips) - length)));
  return position && { ...look, id: newId(), sourceId: clips[position.index].sourceId, time: position.sourceTime, length };
}

export function placeTitles(titles: readonly Title[], clips: readonly Clip[]): PlacedTitle[] {
  const total = totalDuration(clips);
  const placed = titles.flatMap((title): PlacedTitle[] => {
    const found = anchor(clips, title);
    // Ha a jelenetét kivágták, a cím sem kell. Ha csak az eleje hiányzik, a maradéknál jelenik meg.
    if (!found || found.missed >= title.length || !title.text.trim()) return [];
    return [{ from: found.at, to: Math.min(total, found.at + title.length), title }];
  }).sort((a, b) => a.from - b.from);
  // Egy helyen egyszerre egy szöveg lehet: az újabb leváltja az előzőt.
  placed.forEach((item, i) => {
    const next = placed.slice(i + 1).find((other) => other.title.style === item.title.style);
    if (next) item.to = Math.min(item.to, next.from);
  });
  return placed.filter((item) => item.to - item.from >= SHORTEST);
}

/** A kész videó [from, to) részére eső címek, a rész elejétől számolva. */
export const sliceTitles = (placed: readonly PlacedTitle[], from: number, to: number): PlacedTitle[] => placed
  .filter((item) => Math.min(item.to, to) - Math.max(item.from, from) >= SHORTEST)
  .map((item) => ({ ...item, from: item.from - from, to: item.to - from }));

const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** Megjelenés és eltűnés: átlátszóság 0–1, és hogy a kép rövidebb oldalához mérve mennyivel van lejjebb a helyénél. */
export function titleMotion({ from, to }: Range, time: number): { alpha: number; drop: number } | null {
  if (time < from || time >= to) return null;
  const shown = smooth((time - from) / FADE_IN);
  const alpha = Math.min(shown, smooth((to - time) / FADE_OUT));
  return alpha > 0.002 ? { alpha, drop: (1 - shown) * 0.03 } : null;
}

export type PaintedSegment = Segment & { painted?: boolean };

/** A címek alatti részeket külön szakaszokra bontja, mert csak azokat kell újrakódolni. */
export function splitPainted(segments: readonly Segment[], ranges: readonly Range[]): PaintedSegment[] {
  /** Ennél rövidebb maradékot nem hagyunk meg külön. */
  const crumb = 0.05;
  const out: PaintedSegment[] = [];
  let start = 0;
  for (const segment of segments) {
    const end = start + clipLength(segment);
    const under = ranges.filter((r) => r.to > start && r.from < end).sort((a, b) => a.from - b.from);
    if (speedOf(segment) !== 1) {
      out.push(under.length ? { ...segment, painted: true } : segment); // ez egyébként is egészben kódolódik újra
    } else {
      const base = segment.in - start;
      let at = start;
      const add = (to: number, painted: boolean) => {
        if (to <= at) return;
        out.push({ ...segment, in: at === start ? segment.in : at + base, out: to === end ? segment.out : to + base, ...(painted && { painted }) });
        at = to;
      };
      for (const range of under) {
        if (range.from - at > crumb) add(range.from, false);
        add(end - range.to > crumb ? Math.max(at, range.to) : end, true);
      }
      add(end, false);
    }
    start = end;
  }
  return out;
}
