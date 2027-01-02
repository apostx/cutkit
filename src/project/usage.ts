import { neededFolder } from './disk';
import { PROXY, finishedProxies, removeProxies } from '../media/proxy';
import { allItems, fileSizes, listProjects, madeOf } from './store';
import { totalDuration } from '../model/timeline';

/** A letölthető nagy részek mappái. */
export type ModuleId = 'speech' | 'translator' | 'german' | 'speaker';
const FOLDERS: [RegExp, ModuleId][] = [[/^beszedfelismero-/, 'speech'], [/^fordito-/, 'translator'], [/^nemet-fordito-/, 'german'], [/^felolvaso-/, 'speaker']];
const LARGE = 'nagy-reszek';

export interface ProjectUsage {
  id: string;
  name: string;
  savedAt: number;
  length: number;
  bytes: number;
}

/** Mi mennyi helyet foglal a böngésző tárában, bájtban. */
export interface Usage {
  modules: Record<ModuleId, number>;
  proxies: number;
  projects: ProjectUsage[];
  /** Kész videók, amiket a telefon még nem mentett ki, vagy kimentett, de a másolat megmaradt. */
  exports: number;
  /** Állandó intró, outró és stílus. */
  library: number;
  /** A program fájljai, és az első használatkor letöltött részei. */
  app: number;
  extras: number;
  /** Ennyit használ összesen, és ennyit adhat a böngésző; null, ha nem árulja el. */
  used: number | null;
  quota: number | null;
}

const entries = (dir: FileSystemDirectoryHandle) => (dir as unknown as { values(): AsyncIterable<FileSystemHandle> }).values();

async function sizeOf(handle: FileSystemHandle): Promise<number> {
  if (handle.kind === 'file') return (handle as FileSystemFileHandle).getFile().then((f) => f.size, () => 0);
  let sum = 0;
  for await (const inner of entries(handle as FileSystemDirectoryHandle)) sum += await sizeOf(inner);
  return sum;
}

async function cacheSize(wanted: (name: string) => boolean): Promise<number> {
  let sum = 0;
  for (const name of (await caches.keys()).filter(wanted)) {
    const cache = await caches.open(name);
    for (const request of await cache.keys()) sum += (await (await cache.match(request))?.blob())?.size ?? 0;
  }
  return sum;
}

export async function measureUsage(): Promise<Usage> {
  const out: Usage = { modules: { speech: 0, translator: 0, german: 0, speaker: 0 }, proxies: 0, projects: [], exports: 0, library: 0, app: 0, extras: 0, used: null, quota: null };
  const made = new Map<string, number>();
  try {
    for await (const handle of entries(await neededFolder())) {
      const bytes = await sizeOf(handle);
      const module = FOLDERS.find(([pattern]) => pattern.test(handle.name))?.[1];
      const id = madeOf(handle.name);
      if (module) out.modules[module] += bytes;
      else if (PROXY.test(handle.name)) out.proxies += bytes;
      else if (id) made.set(id, bytes);
      else if (/\.(mp4|m4a)$/.test(handle.name)) out.exports += bytes;
    }
  } catch { /* privát ablakban nincs ilyen tárhely */ }
  try {
    const copies = await fileSizes();
    out.projects = (await listProjects()).map(({ id, clips, sources, music, savedAt }) => ({
      id, savedAt, length: totalDuration(clips), name: sources.find((s) => s.id === clips[0]?.sourceId)?.name ?? 'Videó',
      bytes: [...sources.map((s) => s.id), ...(music ? [music.id] : [])].reduce((sum, key) => sum + (copies.get(key) ?? 0) + (made.get(key) ?? 0), 0),
    }));
    for (const item of await allItems()) out.library += item.kind === 'style' ? (item.logo?.file.size ?? 0) + (item.music?.file.size ?? 0) : item.file.size;
  } catch { /* az adatbázis most nem érhető el; a többi attól még látszik */ }
  if (typeof caches !== 'undefined') {
    out.app = await cacheSize((name) => name.startsWith('cutkit-')).catch(() => 0);
    out.extras = await cacheSize((name) => name === LARGE).catch(() => 0);
  }
  const { usage, quota } = await navigator.storage?.estimate?.() ?? {};
  return { ...out, used: usage ?? null, quota: quota ?? null };
}

export const removeAllProxies = () => removeProxies(finishedProxies());
/** Legközelebb, ha kell, újra letöltődik. */
export const removeExtras = () => caches.delete(LARGE);
