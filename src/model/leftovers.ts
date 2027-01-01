import type { Range } from '../audio/silence';
import { MIN_CLIP, clipStart, newId } from './timeline';
import type { Project } from './project';
import type { Clip, Source } from './types';

/** A felvétel egy része, ami nincs benne a vágásban; az idő a felvétel ideje. */
export interface Leftover extends Range {
  sourceId: string;
}

/** Ennél rövidebb maradékot nem ajánlunk fel: az csak a vágás pontatlansága. */
const CRUMB = 0.2;

/**
 * Minden, ami a felvételekből most kimaradt, mindegy, hogyan: levágva, törölve vagy csendként kivéve. Nem külön
 * nyilvántartás, hanem a felvételek és az idősáv különbsége, ezért visszavonás után is pontos.
 */
export function leftovers({ clips, dubs }: Pick<Project, 'clips' | 'dubs'>, sources: ReadonlyMap<string, Source>): Leftover[] {
  const used = new Set(clips.filter((c) => !c.fixed).map((c) => c.sourceId));
  const root = (s: Source) => s.turned?.from ?? s.id;
  const roots = new Set([...used].map((id) => sources.get(id)).filter((s) => s !== undefined).map(root));
  return [...sources.values()].flatMap((source) => {
    if (source.still || source.sound || dubs[source.id]?.camera) return [];
    // Ami nem volt az idősávon (bevágókép, logó), az nem maradék; aminek az elforgatott változata van bent, az sem.
    if (!used.has(source.id) && (!source.footage || roots.has(root(source)))) return [];
    const shown: Range[] = clips.flatMap((c) => {
      if (c.freeze) return [];
      if (c.sourceId === source.id) return [{ from: c.in, to: c.out }];
      const camera = dubs[c.sourceId]?.camera;
      if (camera?.of === source.id) return [{ from: c.in - camera.offset, to: c.out - camera.offset }];
      const origin = sources.get(c.sourceId)?.origin;
      return origin?.id === source.id ? [{ from: origin.in, to: origin.out }] : [];
    }).sort((a, b) => a.from - b.from);
    const out: Leftover[] = [];
    let at = 0;
    for (const { from, to } of [...shown, { from: source.duration, to: Infinity }]) {
      if (from - at >= CRUMB) out.push({ sourceId: source.id, from: at, to: from });
      at = Math.max(at, to);
    }
    return out;
  });
}

/** Visszateszi a kivágott részt oda, ahol a felvételben volt; `at` az új darab kezdete az idősávon. */
export function putBack(clips: readonly Clip[], { sourceId, from, to }: Leftover): { clips: Clip[]; at: number } {
  const own = clips.map((c, i) => ({ c, i })).filter(({ c }) => c.sourceId === sourceId && !c.fixed && !c.freeze);
  const before = own.filter(({ c }) => c.out <= from + 1e-3).sort((a, b) => b.c.out - a.c.out || b.i - a.i)[0];
  const after = own.filter(({ c }) => c.in >= to - 1e-3).sort((a, b) => a.c.in - b.c.in || a.i - b.i)[0];
  const end = clips.length > 0 && clips[clips.length - 1].fixed === 'outro' ? clips.length - 1 : clips.length;
  const index = before ? before.i + 1 : after ? after.i : end;
  // A kép igazítása és a hangerő a szomszédjáé, különben a visszatett rész kilógna.
  const like = (before ?? after)?.c;
  const clip: Clip = { id: newId(), sourceId, in: from, out: Math.max(to, from + MIN_CLIP), muted: like?.muted ?? false, ...(like?.view && { view: like.view }), ...(like?.gain !== undefined && { gain: like.gain }) };
  const next = [...clips.slice(0, index), clip, ...clips.slice(index)];
  return { clips: next, at: clipStart(next, index) };
}
