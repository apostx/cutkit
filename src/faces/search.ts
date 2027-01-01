import { isPhone } from '../device';
import { uncovered, type FaceMap } from '../model/faces';
import type { Segment, Source } from '../model/types';
import { assign, type Known } from './people';
import type { FaceMessage, FaceRequest } from './worker';

export type SearchStatus =
  | { name: 'idle' }
  /** `left`: becsült hátralévő másodperc, ha már van miből becsülni. */
  | { name: 'searching'; ratio: number; left: number | null }
  | { name: 'failed'; message: string };

/** Ekkora darabokra osztjuk, hogy több szálon haladhasson, és a kész rész ne vesszen el. */
const CHUNK = 60;

let status: SearchStatus = { name: 'idle' };
let stop: (() => void) | null = null;
const listeners = new Set<() => void>();
const set = (next: SearchStatus) => {
  status = next;
  listeners.forEach((listener) => listener());
};

export const searchStatus = () => status;
export function subscribeSearch(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Amiben még nem kerestünk arcot. Az intró és az outró szándékosan olyan, amilyen. */
export const toSearch = (segments: readonly Segment[], { seen }: FaceMap) => uncovered(segments.filter((s) => !s.fixed), seen, 0.25);

export function startSearch(segments: readonly Segment[], sources: ReadonlyMap<string, Source>, faces: FaceMap, onLearn: (learn: (old: FaceMap) => FaceMap) => void) {
  const tasks = segments.flatMap(({ sourceId, in: from, out }) => {
    const count = Math.ceil((out - from) / CHUNK);
    return Array.from({ length: count }, (_, i) => ({ sourceId, from: from + ((out - from) * i) / count, to: from + ((out - from) * (i + 1)) / count }));
  });
  if (status.name === 'searching' || tasks.length === 0) return;
  const total = tasks.reduce((sum, t) => sum + t.to - t.from, 0);
  const size = Math.min(tasks.length, isPhone() ? 1 : Math.max(1, Math.min(3, Math.floor(navigator.hardwareConcurrency / 2))));
  const workers = Array.from({ length: size }, () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }));
  const end = (next: SearchStatus) => {
    workers.forEach((worker) => worker.terminate());
    stop = null;
    set(next);
  };
  stop = () => end({ name: 'idle' });
  set({ name: 'searching', ratio: 0, left: null });

  const known: Known[] = [];
  let done = 0;
  let begun: { at: number; done: number } | null = null;
  let finished = 0;
  let shown = 0;
  const progress = (seconds: number) => {
    done += seconds;
    const now = performance.now();
    begun ??= { at: now, done };
    if (now - shown < 150) return;
    shown = now;
    const spent = (now - begun.at) / 1000;
    set({ name: 'searching', ratio: Math.min(1, done / total), left: spent > 2 ? (spent / (done - begun.done)) * (total - done) : null });
  };
  const ask = (worker: Worker, request: FaceRequest) => worker.postMessage(request);
  let next = 0;
  const feed = (worker: Worker) => {
    const task = tasks[next++];
    if (!task) return;
    worker.onmessage = ({ data }: MessageEvent<FaceMessage>) => {
      if (data.type === 'step') progress(data.seconds);
      else if (data.type === 'error') end({ name: 'failed', message: data.message });
      else if (data.type === 'found') {
        const before = new Set(known.map(({ id }) => id));
        const people = assign(known, data.faces);
        const tracks = data.faces.map(({ points }, i) => ({ sourceId: task.sourceId, person: people[i], from: points[0].time, to: points[points.length - 1].time, points }));
        const fresh = [...new Set(people)].filter((id) => !before.has(id)).map((id) => ({ id, picture: data.faces[people.indexOf(id)].picture }));
        onLearn((old) => ({ tracks: [...old.tracks, ...tracks], people: [...old.people, ...fresh], seen: [...old.seen, task] }));
        if (++finished === tasks.length) end({ name: 'idle' });
        else feed(worker);
      }
    };
    ask(worker, { type: 'look', file: sources.get(task.sourceId)!.file, from: task.from, to: task.to });
  };
  for (const worker of workers) worker.onerror = () => end({ name: 'failed', message: 'Az arckeresés váratlanul leállt. Próbáld újra: ami már kész, megmaradt.' });
  // Előbb a korábban talált emberek, hogy az új részekben is ugyanazok legyenek.
  workers[0].onmessage = ({ data }: MessageEvent<FaceMessage>) => {
    if (data.type === 'error') return end({ name: 'failed', message: data.message });
    if (data.type !== 'prints') return;
    faces.people.forEach(({ id }, i) => known.push({ id, prints: [data.prints[i]], small: false }));
    workers.forEach(feed);
  };
  ask(workers[0], { type: 'known', pictures: faces.people.map(({ picture }) => picture) });
}

/** Megszakítás; ami már kész, megmarad. */
export function cancelSearch() {
  stop?.();
}
