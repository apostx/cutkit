import { neededFolder, roomLeft } from '../project/disk';
import type { Source } from '../model/types';
import { ExportCanceled, ownDestination, startExport } from '../export/client';

/** Ekkora képet kap az előnézet; a mentéshez mindig az eredeti megy. */
const LONG = 960;
/** Bájt másodpercenként: 1,6 Mbit/s kép és a hang. */
const BITRATE = 1_600_000;
const RATE = (BITRATE + 128_000) / 8;
const KEY = 'cutkit-elonezetek';

export type ProxyStatus =
  | { name: 'idle' }
  /** `left`: becsült hátralévő másodperc, ha már van miből becsülni. */
  | { name: 'making'; ratio: number; left: number | null }
  | { name: 'failed'; message: string };

let status: ProxyStatus = { name: 'idle' };
let stop: (() => void) | null = null;
const listeners = new Set<() => void>();
const set = (next: ProxyStatus) => {
  status = next;
  listeners.forEach((listener) => listener());
};
export const proxyStatus = () => status;
export function subscribeProxy(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const proxyName = (id: string) => `elonezet-${id}.render`;
export const PROXY = /^elonezet-(.+)\.render$/;

/** Csak a hibátlanul elkészült másolat használható; a félbemaradtnak is ugyanez a neve, ezért külön jegyezzük. */
export function finishedProxies(): ReadonlySet<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}
const remember = (ids: Iterable<string>) => localStorage.setItem(KEY, JSON.stringify([...ids]));

/** Nagy felbontásnál vagy sok kockánál van értelme; az itt készült és az álló felvételnél nincs. */
export const wantsProxy = ({ width, height, frameRate, still, sound, made }: Source) =>
  !still && !sound && !made && width * height * Math.max(1, frameRate / 30) > 1920 * 1080 * 1.3;
export const proxyBytes = (sources: readonly Source[]) => sources.reduce((sum, s) => sum + s.duration * RATE, 0);

async function open(id: string): Promise<string | null> {
  try {
    const file = await (await (await neededFolder()).getFileHandle(proxyName(id))).getFile();
    return file.size > 0 ? URL.createObjectURL(new File([file], 'elonezet.mp4', { type: 'video/mp4' })) : null;
  } catch {
    return null;
  }
}

/** Az ezekhez a felvételekhez korábban elkészült másolatok címe. */
export async function findProxies(ids: Iterable<string>): Promise<Map<string, string>> {
  const ready = finishedProxies();
  const found = new Map<string, string>();
  for (const id of ids) {
    const url = ready.has(id) ? await open(id) : null;
    if (url) found.set(id, url);
  }
  return found;
}

/** Egymás után elkészíti a másolatokat; közben lehet dolgozni, és amelyik kész, az azonnal használatba jön. */
export function makeProxies(sources: readonly Source[], onReady: (id: string, url: string) => void) {
  if (status.name === 'making' || sources.length === 0) return;
  const total = sources.reduce((sum, s) => sum + s.duration, 0);
  const startedAt = performance.now();
  let before = 0;
  let canceled = false;
  set({ name: 'making', ratio: 0, left: null });
  const run = async () => {
    if (proxyBytes(sources) > await roomLeft()) throw new Error(`Nincs elég hely: kb. ${Math.ceil(proxyBytes(sources) / 1e6)} MB kellene. Szabadíts fel tárhelyet, és próbáld újra.`);
    for (const source of sources) {
      const scale = Math.min(1, LONG / Math.max(source.width, source.height));
      const [width, height] = [source.width, source.height].map((n) => Math.round((n * scale) / 2) * 2);
      const job = startExport({
        segments: [{ sourceId: source.id, in: 0, out: source.duration, muted: !source.hasAudio }], sources: new Map([[source.id, { ...source, dub: undefined }]]),
        destination: await ownDestination(proxyName(source.id)), smart: false, enhance: null, picture: false, zoom: null, music: null,
        titles: [], inserts: [], covers: [], ghosts: [], sounds: [],
        // Sűrű kulcskockák: így a lejátszófej húzása is azonnali.
        precise: { width, height, bitrate: BITRATE, keyFrames: 0.5 },
        onProgress: (done, length) => {
          const ratio = (before + Math.min(1, done / length) * source.duration) / total;
          const spent = (performance.now() - startedAt) / 1000;
          if (!canceled) set({ name: 'making', ratio, left: spent > 3 && ratio > 0.002 ? (spent / ratio) * (1 - ratio) : null });
        },
        onAnalysis: () => {},
      });
      stop = () => {
        canceled = true;
        job.cancel();
      };
      const copy = await job.result;
      if (canceled) throw new ExportCanceled();
      remember([...finishedProxies(), source.id]);
      // Privát ablakban csak a memóriában van meg, onnan kell lejátszani.
      const url = await open(source.id) ?? (copy && URL.createObjectURL(copy));
      if (url) onReady(source.id, url);
      before += source.duration;
    }
  };
  run().then(() => set({ name: 'idle' }), (error) => set(canceled ? { name: 'idle' } : { name: 'failed', message: (error as Error).message })).finally(() => { stop = null; });
}

/** Megszakítás; ami már elkészült, megmarad. */
export const cancelProxies = () => stop?.();

export async function removeProxies(ids: Iterable<string>) {
  const gone = new Set(ids);
  remember([...finishedProxies()].filter((id) => !gone.has(id)));
  try {
    const root = await neededFolder();
    for (const id of gone) await root.removeEntry(proxyName(id)).catch(() => {});
  } catch {
    // Privát ablakban nincs ilyen tárhely.
  }
}
