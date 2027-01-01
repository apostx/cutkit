import { useEffect, useState } from 'react';
import { inspectSource } from '../export/client';
import { sampleWindows, type Inspection } from '../model/advice';
import type { Clip, Source } from '../model/types';

/** Ami egyszer kiderült egy felvételről, az a lap bezárásáig megmarad. */
const known = new Map<string, Inspection>();
const MOST_SOURCES = 3;

/** Belenéz a legtöbbet használt felvételekbe. Null, amíg dolgozik. */
export function useInspections(clips: readonly Clip[], sources: ReadonlyMap<string, Source>): ReadonlyMap<string, Inspection> | null {
  const [found, setFound] = useState<ReadonlyMap<string, Inspection> | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    const used = new Map<string, number>();
    for (const c of clips) if (!c.fixed && !c.freeze) used.set(c.sourceId, (used.get(c.sourceId) ?? 0) + c.out - c.in);
    const chosen = [...used].sort((a, b) => b[1] - a[1]).slice(0, MOST_SOURCES).map(([id]) => sources.get(id)!).filter((s) => !s.still);
    const look = async () => {
      for (const source of chosen) {
        if (known.has(source.id)) continue;
        // Ami itt készült, annak a képével már foglalkozott; a hangja viszont az eredeti.
        const windows = { picture: source.made ? [] : sampleWindows(clips, source.id, 3, 1.5), sound: source.hasAudio ? sampleWindows(clips, source.id, 3, 15) : [] };
        const inspection = await inspectSource(source, windows, abort.signal, () => {}).catch((): Inspection => ({ picture: null, sound: null }));
        if (abort.signal.aborted) return;
        known.set(source.id, source.made ? { ...inspection, picture: null } : inspection);
      }
      setFound(new Map(chosen.map(({ id }) => [id, known.get(id)!])));
    };
    void look();
    return () => abort.abort();
  }, [clips, sources]);
  return found;
}
