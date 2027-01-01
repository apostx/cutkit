import { anchor, clipLength, locate, newId, totalDuration } from './timeline';
import type { Clip } from './types';
import type { View } from './view';

/** Ráközelítés egy részletre: lágyan odaúszik, ott marad, majd vissza. A jelenethez kötődik, mint a cím. */
export interface Focus {
  id: string;
  sourceId: string;
  time: number;
  length: number;
  /** A részlet közepe a látható kép arányában. */
  x: number;
  y: number;
  /** Hányszorosára nagyít. */
  zoom: number;
}

export interface PlacedFocus {
  from: number;
  to: number;
  focus: Focus;
}

export const FOCUS_LENGTHS = [3, 5, 10, 20] as const;
/** Ennyi idő alatt úszik oda, illetve vissza; rövid közelítésnél arányosan gyorsabb. */
const GLIDE = 0.7;

export function focusAtTime(clips: readonly Clip[], time: number, draft: Pick<Focus, 'length' | 'x' | 'y' | 'zoom'>): Focus | null {
  const position = locate(clips, Math.min(time, Math.max(0, totalDuration(clips) - 0.5)));
  return position && { ...draft, id: newId(), sourceId: clips[position.index].sourceId, time: position.sourceTime };
}

export function placeFocuses(focuses: readonly Focus[], clips: readonly Clip[]): PlacedFocus[] {
  const total = clips.reduce((sum, c) => sum + clipLength(c), 0);
  const placed = focuses.flatMap((focus): PlacedFocus[] => {
    const found = anchor(clips, focus);
    return found && found.missed < focus.length ? [{ from: found.at, to: Math.min(total, found.at + focus.length), focus }] : [];
  }).sort((a, b) => a.from - b.from);
  // Egyszerre egy helyre lehet közelíteni: a következő leváltja az előzőt.
  placed.forEach((item, i) => {
    if (placed[i + 1]) item.to = Math.min(item.to, placed[i + 1].from);
  });
  return placed.filter((item) => item.to - item.from > 0.1);
}

const ease = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * x * (x * (6 * x - 15) + 10);
};

/** A kép kivágása az adott pillanatban; undefined, ha a teljes kép látszik. */
export function focusView(placed: readonly PlacedFocus[], time: number): View | undefined {
  const item = placed.find(({ from, to }) => time >= from && time < to);
  if (!item) return undefined;
  const { from, to, focus: { x, y, zoom } } = item;
  const glide = Math.min(GLIDE, (to - from) / 3);
  const near = Math.min(ease((time - from) / glide), ease((to - time) / glide));
  // A nagyítás arányosan nő, így végig egyforma gyorsnak látszik.
  const scale = zoom ** near;
  return scale < 1.001 ? undefined : { tilt: 0, zoom: scale, x: 0.5 + (x - 0.5) * near, y: 0.5 + (y - 0.5) * near };
}
