import { containBox } from '../picture/fill';
import { focusView, type PlacedMove } from './focus';
import { compilePath, pathAt } from './path';
import { locate } from './timeline';
import type { PlacedTitle, TrackSpot } from './titles';
import type { Clip, Source } from './types';
import { throughView } from './view';

const RATE = 30;
/** Ennyi képkockányi átlag mindkét irányba: a követés remegése így nem látszik a szövegen. */
const CALM = 4;

/** A követő címkék útja a kész képen: a felvétel igazításán, a közelítéseken és a más alakú kép sávjain át. */
export function withTracks(placed: readonly PlacedTitle[], clips: readonly Clip[], sources: ReadonlyMap<string, Pick<Source, 'width' | 'height'>>, moves: readonly PlacedMove[], size: { width: number; height: number }): PlacedTitle[] {
  return placed.flatMap((item): PlacedTitle[] => {
    const { points } = item.title;
    if (item.title.style !== 'tag') return [item];
    const runs = compilePath(points ?? [], clips);
    if (runs.length === 0) return [];
    const raw = Array.from({ length: Math.max(2, Math.ceil((item.to - item.from) * RATE) + 1) }, (_, i): TrackSpot => {
      const at = Math.min(item.to, item.from + i / RATE);
      const spot = pathAt(runs, at) ?? { x: 0.5, y: 0.5 };
      const clip = clips[locate(clips, Math.min(at, item.to - 1e-3))!.index];
      const { width, height } = sources.get(clip.sourceId)!;
      const own = throughView(clip.view, spot.x, spot.y, width, height);
      const near = throughView(focusView(moves, at), own.x, own.y, width, height);
      const box = containBox(width / height, size.width, size.height);
      return { at, x: (box.x + near.x * box.width) / size.width, y: (box.y + near.y * box.height) / size.height };
    });
    const mean = (i: number, key: 'x' | 'y') => {
      const [a, b] = [Math.max(0, i - CALM), Math.min(raw.length - 1, i + CALM)];
      let sum = 0;
      for (let k = a; k <= b; k++) sum += raw[k][key];
      return sum / (b - a + 1);
    };
    return [{ ...item, track: raw.map(({ at }, i) => ({ at, x: mean(i, 'x'), y: mean(i, 'y') })) }];
  });
}
