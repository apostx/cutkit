import type { Clip, Source } from '../model/types';
import type { Chapters } from '../model/chapters';
import type { Zoom } from '../model/zoom';
import { reopen } from './files';

export interface SavedSource {
  id: string;
  name: string;
  fileName: string;
  size: number;
  duration: number;
  handle?: FileSystemFileHandle;
}

export interface SavedProject {
  id: string;
  savedAt: number;
  clips: Clip[];
  time: number;
  sources: SavedSource[];
  zoom?: Zoom;
  chapters?: Chapters;
}

/** Ennyi félkész vágást őrzünk meg. */
const KEEP = 5;
/** Ekkora fájlig a videót is eltesszük, ha nem lehet hivatkozni rá. A nagyobbat újra ki kell választani. */
const COPY_LIMIT = 200e6;

let database: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('cutkit', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('projects', { keyPath: 'id' });
      request.result.createObjectStore('files');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    database = null;
    throw error;
  });
  return database;
}

const result = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
const finished = (transaction: IDBTransaction) => new Promise<void>((resolve, reject) => {
  transaction.oncomplete = () => resolve();
  transaction.onabort = () => reject(transaction.error);
});

export async function saveProject(
  id: string, clips: readonly Clip[], sources: Map<string, Source>, extras: Pick<Required<SavedProject>, 'time' | 'zoom' | 'chapters'>,
) {
  const db = await open();
  // A visszavonással még visszahozható forrásokat is megtartjuk, ezért nem csak a használtakat mentjük.
  const all = [...sources.values()];
  const project: SavedProject = {
    id,
    savedAt: Date.now(),
    clips: [...clips],
    ...extras,
    sources: all.map(({ id: sourceId, name, file, duration, handle }) => ({
      id: sourceId, name, fileName: file.name, size: file.size, duration, ...(handle && { handle }),
    })),
  };
  const write = db.transaction('projects', 'readwrite');
  write.objectStore('projects').put(project);
  await finished(write);

  const stored = new Set(await result(db.transaction('files').objectStore('files').getAllKeys()));
  for (const source of all) {
    if (source.handle || stored.has(source.id) || source.file.size > COPY_LIMIT) continue;
    try {
      const copy = db.transaction('files', 'readwrite');
      copy.objectStore('files').put(source.file, source.id);
      await finished(copy);
    } catch {
      break; // nincs elég hely: folytatáskor majd újra ki kell választani
    }
  }
}

/** A mentett vágások, a legfrissebb elöl. A régieket közben kitakarítja. */
export async function listProjects(): Promise<SavedProject[]> {
  const db = await open();
  const all = await result(db.transaction('projects').objectStore('projects').getAll() as IDBRequest<SavedProject[]>);
  all.sort((a, b) => b.savedAt - a.savedAt);
  const kept = all.slice(0, KEEP);
  const used = new Set(kept.flatMap((p) => p.sources.map((s) => s.id)));
  const clean = db.transaction(['projects', 'files'], 'readwrite');
  for (const old of all.slice(KEEP)) clean.objectStore('projects').delete(old.id);
  const files = clean.objectStore('files');
  for (const key of await result(files.getAllKeys())) if (!used.has(String(key))) files.delete(key);
  await finished(clean);
  return kept;
}

export async function deleteProject(id: string) {
  const transaction = (await open()).transaction('projects', 'readwrite');
  transaction.objectStore('projects').delete(id);
  await finished(transaction);
}

/** Megkeresi a mentett vágás fájljait. Ami hiányzik, azt a felhasználónak kell újra kiválasztania. */
export async function findFiles(project: SavedProject): Promise<Map<string, { file: File; handle?: FileSystemFileHandle }>> {
  const found = new Map<string, { file: File; handle?: FileSystemFileHandle }>();
  for (const { id, handle, size } of project.sources) {
    if (handle) {
      const file = await reopen(handle);
      if (file && file.size === size) found.set(id, { file, handle });
    } else {
      const file = await result((await open()).transaction('files').objectStore('files').get(id) as IDBRequest<File | undefined>);
      if (file) found.set(id, { file });
    }
  }
  return found;
}

/** Melyik hiányzó forrás lehet ez a fájl? A telefon átnevezheti, ezért a név csak az egyik támpont. */
export function matchSource(missing: SavedSource[], file: { name: string; size: number }, duration: number): SavedSource | undefined {
  return missing.find((s) => s.fileName === file.name && s.size === file.size)
    ?? missing.find((s) => s.size === file.size)
    ?? missing.find((s) => Math.abs(s.duration - duration) < 0.05);
}
