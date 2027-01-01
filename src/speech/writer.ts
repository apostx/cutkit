import { isMuted } from '../model/timeline';
import { addHeard, unheard, type Transcript } from '../model/transcript';
import { placeSound, sliceSound } from '../audio/pcm';
import type { Segment, Source } from '../model/types';
import { transcribe } from './client';

export type WritingStatus =
  | { name: 'idle' }
  /** `left`: becsült hátralévő másodperc, ha már van miből becsülni. */
  | { name: 'writing'; ratio: number; left: number | null }
  | { name: 'failed'; message: string };

/** A leírás is az egész oldalhoz tartozik: bezárt ablaknál is halad, és a kész részek azonnal használhatók. */
let status: WritingStatus = { name: 'idle' };
let running: AbortController | null = null;
const listeners = new Set<() => void>();

const set = (next: WritingStatus) => {
  status = next;
  listeners.forEach((listener) => listener());
};

export const writingStatus = () => status;
export function subscribeWriting(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Amit a megadott részből még le kell írni. Ahol nem szól a felvétel saját hangja, ott nincs mit. */
export const toWrite = (segments: readonly Segment[], sources: ReadonlyMap<string, Source>, transcript: Transcript) =>
  // A gyorsított részt is az eredeti tempójában írjuk le; az intró és az outró zenéjében nincs mit.
  unheard(segments.filter((s) => !s.fixed && !isMuted(s) && sources.get(s.sourceId)?.hasAudio), transcript).map(({ speed: _, dissolve: _d, ...rest }) => rest);

/** Az egymás után fűzött szakaszok [from, to) része. */
function slice(segments: readonly Segment[], from: number, to: number): Segment[] {
  return sliceSound(placeSound(segments), from, to).map(({ sourceId, start, end, muted }) => ({ sourceId, in: start, out: end, muted }));
}

export function startWriting(segments: readonly Segment[], sources: Map<string, Source>, onLearn: (learn: (old: Transcript) => Transcript) => void) {
  if (status.name === 'writing' || segments.length === 0) return;
  const abort = new AbortController();
  running = abort;
  set({ name: 'writing', ratio: 0, left: null });
  let begun: { at: number; ratio: number } | null = null;
  transcribe(placeSound(segments), sources, abort.signal, ({ words, from, to, total }) => {
    onLearn((old) => addHeard(old, slice(segments, from, to), words.map((w) => ({ ...w, from: w.from - from, to: w.to - from }))));
    const ratio = to / total;
    // Az első részlet ideje az indulást is tartalmazza, abból nem becsülünk.
    const left = begun && ratio > begun.ratio ? ((performance.now() - begun.at) / 1000 / (ratio - begun.ratio)) * (1 - ratio) : null;
    begun ??= { at: performance.now(), ratio };
    if (!abort.signal.aborted) set({ name: 'writing', ratio, left });
  }).then(() => set({ name: 'idle' }), (problem) => {
    if (!abort.signal.aborted) set({ name: 'failed', message: (problem as Error).message });
  });
}

/** Megszakítás; ami már kész, megmarad. */
export function cancelWriting() {
  running?.abort();
  running = null;
  set({ name: 'idle' });
}
