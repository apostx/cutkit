import type { Segment, Source } from '../model/types';
import type { PreciseSettings } from './run';

export type Destination =
  /** Közvetlenül a kiválasztott fájlba ír (asztali Chrome, Edge). */
  | { kind: 'file'; handle: FileSystemFileHandle }
  /** A böngésző saját tárhelyére ír, onnan lehet letölteni vagy megosztani (telefon, Safari, Firefox). */
  | { kind: 'storage'; name: string };

export interface ExportJob {
  segments: Segment[];
  files: { id: string; file: File }[];
  destination: Destination;
  precise: PreciseSettings | null;
}

export type WorkerMessage =
  | { type: 'progress'; done: number; total: number }
  | { type: 'done' }
  | { type: 'error'; message: string };

export interface RunningExport {
  /** A kész fájl, vagy null, ha közvetlenül lemezre ment. */
  result: Promise<File | null>;
  cancel(): void;
}

export class ExportCanceled extends Error {}

export function startExport(
  segments: Segment[],
  sources: Map<string, Source>,
  destination: Destination,
  precise: PreciseSettings | null,
  onProgress: (done: number, total: number) => void,
): RunningExport {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  let cancel = () => {};
  const result = new Promise<File | null>((resolve, reject) => {
    let canceled = false;
    cancel = () => {
      canceled = true;
      worker.postMessage('cancel');
    };
    worker.onmessage = async ({ data }: MessageEvent<WorkerMessage>) => {
      if (data.type === 'progress') return onProgress(data.done, data.total);
      worker.terminate();
      if (data.type === 'error') return reject(canceled ? new ExportCanceled() : new Error(data.message));
      if (destination.kind === 'file') return resolve(null);
      const root = await navigator.storage.getDirectory();
      const stored = await (await root.getFileHandle(destination.name)).getFile();
      resolve(new File([stored], destination.name, { type: 'video/mp4' }));
    };
    worker.onerror = (event) => {
      worker.terminate();
      reject(new Error(event.message || 'A mentés váratlanul leállt.'));
    };
  });
  const ids = new Set(segments.map((s) => s.sourceId));
  const files = [...ids].map((id) => ({ id, file: sources.get(id)!.file }));
  worker.postMessage({ segments, files, destination, precise } satisfies ExportJob);
  return { result, cancel };
}

/** A korábbi, már nem kellő exportok törlése a böngésző tárhelyéről. */
export async function clearStoredExports() {
  try {
    const root = await navigator.storage.getDirectory();
    const names: string[] = [];
    for await (const [name] of (root as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
      if (name.endsWith('.mp4')) names.push(name);
    }
    await Promise.all(names.map((name) => root.removeEntry(name).catch(() => {})));
  } catch {
    // Privát ablakban nincs ilyen tárhely, ilyenkor nincs mit törölni.
  }
}
