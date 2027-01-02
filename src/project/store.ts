import { neededFolder } from './disk';
import type { Clip, Music, Source } from '../model/types';
import { turnFile } from '../media/turn';
import type { Logo } from '../model/logo';
import { EMPTY_PROJECT, type Project } from '../model/project';
import { newId, totalDuration } from '../model/timeline';
import { PROXY, finishedProxies, removeProxies } from '../media/proxy';
import { reopen } from './files';

export interface SavedSource {
  id: string;
  name: string;
  fileName: string;
  size: number;
  duration: number;
  handle?: FileSystemFileHandle;
  /** Elforgatva kell megnyitni. */
  turned?: Source['turned'];
  made?: true;
  origin?: Source['origin'];
  footage?: true;
}

/** A régebben mentett vágásokból a később bevezetett részek hiányozhatnak. */
export interface SavedProject extends Partial<Omit<Project, 'clips' | 'music'>> {
  id: string;
  savedAt: number;
  clips: Clip[];
  time: number;
  sources: SavedSource[];
  /** A zenefájl külön, a videók mellett van eltéve. */
  music?: Omit<Music, 'file'> | null;
}

export const restoreProject = ({ id: _id, savedAt: _at, time: _time, sources: _sources, music: _music, ...edits }: SavedProject, song: Music | null): Project =>
  ({ ...EMPTY_PROJECT, ...edits, music: song });

/** Állandó intró vagy outró: egyszer kell beállítani, utána bármelyik videóba egy gombbal bekerül. */
export interface LibraryItem {
  kind: 'intro' | 'outro';
  file: File;
  /** A fájlnak ez a része kell, másodpercben. */
  in: number;
  out: number;
  /** Új videó kezdésekor magától bekerül. */
  auto: boolean;
}

/** Saját stílus: a logó, a zene és a címek színe, amit minden új videó megkaphat. */
export interface StyleItem {
  kind: 'style';
  auto: boolean;
  titleColors: Project['titleColors'];
  logo: ({ file: File } & Omit<Logo, 'mediaId'>) | null;
  music: Omit<Music, 'id'> | null;
}

/** Ennyi félkész vágást őrzünk meg. */
const KEEP = 5;
/** Ekkora fájlig a videót is eltesszük, ha nem lehet hivatkozni rá. A nagyobbat újra ki kell választani. */
export const COPY_LIMIT = 200e6;

/** Egy másik lapon még a régi változat fut, és az nem engedi frissíteni a tárat. */
export class OldTabOpen extends Error {
  constructor() {
    super('A CutKit frissült, de egy másik lapon még a régi változat van nyitva. Zárd be azt a lapot, addig itt nem működik az automatikus mentés.');
  }
}

let database: Promise<IDBDatabase> | null = null;
let blocked: Promise<never> | null = null;
function open(): Promise<IDBDatabase> {
  if (!database) {
    let refuse = (_: Error) => {};
    blocked = new Promise<never>((_, reject) => { refuse = reject; });
    blocked.catch(() => {});
    database = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('cutkit', 3);
      request.onupgradeneeded = ({ oldVersion }) => {
        if (oldVersion < 1) {
          request.result.createObjectStore('projects', { keyPath: 'id' });
          request.result.createObjectStore('files');
        }
        if (oldVersion < 2) request.result.createObjectStore('library', { keyPath: 'kind' });
        if (oldVersion < 3) request.result.createObjectStore('versions', { keyPath: 'id' }).createIndex('project', 'projectId');
      };
      // A kérés közben él tovább, és a másik lap bezárása után magától teljesül. Újat indítani nem szabad: az is csak várna.
      request.onblocked = () => refuse(new OldTabOpen());
      request.onsuccess = () => {
        request.result.onversionchange = () => {
          request.result.close();
          database = null;
        };
        resolve(request.result);
      };
      request.onerror = () => reject(request.error);
    }).catch((error) => {
      database = null;
      throw error;
    });
  }
  // Ha várakozás után mégis megnyílt, az első nyer, tehát onnantól minden megy.
  return Promise.race([database, blocked!]);
}

const result = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
const finished = (transaction: IDBTransaction) => new Promise<void>((resolve, reject) => {
  transaction.oncomplete = () => resolve();
  transaction.onabort = () => reject(transaction.error);
});

/** A projekt a fájlok nélkül, csak a nevükkel és a méretükkel. */
export const toSaved = (id: string, { music: song, ...edits }: Project, sources: ReadonlyMap<string, Source>, time: number): SavedProject => ({
  id,
  savedAt: Date.now(),
  time,
  ...edits,
  music: song && { id: song.id, name: song.name, volume: song.volume, duration: song.duration, loudness: song.loudness, ...(song.ending && { ending: song.ending }) },
  sources: [...sources.values()].map(({ id: sourceId, name, file, duration, handle, turned, made, origin, footage }) => ({
    id: sourceId, name, fileName: file.name, size: file.size, duration, ...(handle && { handle }), ...(turned && { turned }), ...(made && { made }), ...(origin && { origin }), ...(footage && { footage }),
  })),
});

export async function saveProject(id: string, project: Project, sources: Map<string, Source>, time: number) {
  const db = await open();
  const { music: song } = project;
  // A visszavonással még visszahozható forrásokat is megtartjuk, ezért nem csak a használtakat mentjük.
  const all = [...sources.values()];
  const write = db.transaction('projects', 'readwrite');
  write.objectStore('projects').put(toSaved(id, project, sources, time));
  await finished(write);

  const stored = new Set(await result(db.transaction('files').objectStore('files').getAllKeys()));
  const copies: { id: string; file: File; handle?: FileSystemFileHandle; made?: true }[] = [...(song ? [song] : []), ...all];
  for (const source of copies) {
    if (source.handle || stored.has(source.id) || source.file.size > COPY_LIMIT || (source.made && await isMadeKept(source.id))) continue;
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
  const versions = await result(db.transaction('versions').objectStore('versions').getAll() as IDBRequest<Version[]>);
  const owned = versions.filter((v) => kept.some((p) => p.id === v.projectId));
  const used = new Set([...kept.flatMap((p) => p.sources.map((s) => s.id)), ...[...kept, ...owned.map((v) => v.edits)].flatMap(({ music }) => (music ? [music.id] : []))]);
  const clean = db.transaction(['projects', 'files', 'versions'], 'readwrite');
  for (const old of versions) if (!owned.includes(old)) clean.objectStore('versions').delete(old.id);
  for (const old of all.slice(KEEP)) clean.objectStore('projects').delete(old.id);
  const files = clean.objectStore('files');
  for (const key of await result(files.getAllKeys())) if (!used.has(String(key))) files.delete(key);
  await finished(clean);
  await cleanMade(used);
  return kept;
}

/** A vágásokhoz eltett másolatok mérete. */
export async function fileSizes(): Promise<Map<string, number>> {
  const sizes = new Map<string, number>();
  const request = (await open()).transaction('files').objectStore('files').openCursor();
  await new Promise<void>((resolve, reject) => {
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return resolve();
      sizes.set(String(cursor.key), (cursor.value as File).size);
      cursor.continue();
    };
  });
  return sizes;
}

export async function deleteProject(id: string) {
  const transaction = (await open()).transaction('projects', 'readwrite');
  transaction.objectStore('projects').delete(id);
  await finished(transaction);
}

/** Egy vágás korábbi állapota, amihez vissza lehet térni. */
export interface Version {
  id: string;
  projectId: string;
  at: number;
  name: string;
  /** A program tette el, magától; ezekből csak az utolsó pár marad meg. */
  auto: boolean;
  /** Ekkora volt a kész videó. */
  clips: number;
  length: number;
  /** A leírt szöveg és a megtalált arcok nem szerkesztések, azok maradnak a mostaniak. */
  edits: Partial<Omit<Project, 'music' | 'transcript' | 'faces'>> & { music: Omit<Music, 'file'> | null };
}

const AUTO_VERSIONS = 5;

export async function addVersion(projectId: string, { music: song, transcript: _, faces: _f, ...edits }: Project, { name, auto, at = Date.now() }: { name: string; auto: boolean; at?: number }): Promise<void> {
  const old = await listVersions(projectId);
  if (auto && old.some((v) => v.at >= at)) return; // ez az állapot már megvan
  const version: Version = {
    id: newId(), projectId, at, name, auto, clips: edits.clips.length, length: totalDuration(edits.clips),
    edits: { ...edits, music: song && { id: song.id, name: song.name, volume: song.volume, duration: song.duration, loudness: song.loudness, ...(song.ending && { ending: song.ending }) } },
  };
  const transaction = (await open()).transaction('versions', 'readwrite');
  transaction.objectStore('versions').put(version);
  for (const extra of auto ? old.filter((v) => v.auto).slice(AUTO_VERSIONS - 1) : []) transaction.objectStore('versions').delete(extra.id);
  await finished(transaction);
}

/** Egy vágás eltett változatai, a legfrissebb elöl. */
export async function listVersions(projectId: string): Promise<Version[]> {
  const found = await result((await open()).transaction('versions').objectStore('versions').index('project').getAll(projectId) as IDBRequest<Version[]>);
  return found.sort((a, b) => b.at - a.at);
}

export async function removeVersion(id: string) {
  const transaction = (await open()).transaction('versions', 'readwrite');
  transaction.objectStore('versions').delete(id);
  await finished(transaction);
}

/** Megkeresi a mentett vágás fájljait. Ami hiányzik, azt a felhasználónak kell újra kiválasztania. */
export async function findFiles(project: SavedProject): Promise<Map<string, { file: File; handle?: FileSystemFileHandle }>> {
  const found = new Map<string, { file: File; handle?: FileSystemFileHandle }>();
  for (const source of project.sources) {
    const { id, handle, size, turned } = source;
    const own = source.made && await findMade(source);
    if (own) {
      found.set(id, { file: own });
    } else if (handle) {
      const original = await reopen(handle);
      const file = original && (turned ? await turnFile(original, turned.by) : original);
      if (file && file.size === size) found.set(id, { file, handle });
    } else {
      const file = await result((await open()).transaction('files').objectStore('files').get(id) as IDBRequest<File | undefined>);
      if (file) found.set(id, { file });
    }
  }
  return found;
}

/** A mentett vágás háttérzenéje; null, ha nincs, vagy nem fért el a másolata. */
export async function findSong({ music }: Pick<SavedProject, 'music'>): Promise<Music | null> {
  if (!music) return null;
  const file = await result((await open()).transaction('files').objectStore('files').get(music.id) as IDBRequest<File | undefined>);
  return file ? { ...music, file } : null;
}

/** Melyik hiányzó forrás lehet ez a fájl? A telefon átnevezheti, ezért a név csak az egyik támpont. */
export function matchSource(missing: SavedSource[], file: { name: string; size: number }, duration: number): SavedSource[] {
  for (const same of [
    (s: SavedSource) => s.fileName === file.name && s.size === file.size,
    (s: SavedSource) => s.size === file.size,
    (s: SavedSource) => duration > 0 && Math.abs(s.duration - duration) < 0.05,
  ]) {
    const first = missing.find(same);
    // Ugyanaz a fájl elforgatva is szerepelhet a vágásban.
    if (first) return missing.filter((s) => s === first || (s.fileName === first.fileName && s.size === first.size && (s.turned || first.turned)));
  }
  return [];
}

/**
 * Az itt készült fájlok (pl. megfordított darab) a böngésző saját fájltárában maradnak. Az adatbázisba nem tehetők át:
 * a Chrome ott csak hivatkozást tárolna rájuk.
 */
const MADE = /^keszitett-(.+)\.render$/;
export const madeName = (id: string) => `keszitett-${id}.render`;
export const madeOf = (fileName: string) => MADE.exec(fileName)?.[1];

async function findMade({ id, fileName }: Pick<SavedSource, 'id' | 'fileName'>): Promise<File | null> {
  try {
    const file = await (await (await neededFolder()).getFileHandle(madeName(id))).getFile();
    if (file.size === 0) return null;
    return new File([file], fileName, { type: 'video/mp4', lastModified: file.lastModified });
  } catch {
    return null;
  }
}

const inFolder = new Set<string>();
/** Megvan-e a saját tárban. Ahol oda nem lehet írni, ott az adatbázisba kell tenni, mert újra kiválasztani nem tudná senki. */
async function isMadeKept(id: string) {
  if (!inFolder.has(id) && await findMade({ id, fileName: id })) inFolder.add(id);
  return inFolder.has(id);
}

/** Kitörli azokat az itt készült fájlokat, amiket már egyik vágás sem használ. */
async function cleanMade(used: ReadonlySet<string>) {
  try {
    const root = await neededFolder();
    const names: string[] = [];
    const ready = finishedProxies();
    for await (const name of (root as unknown as { keys(): AsyncIterable<string> }).keys()) names.push(name);
    await removeProxies([...ready].filter((id) => !used.has(id)));
    for (const name of names) {
      const copy = PROXY.exec(name)?.[1];
      if (copy && !ready.has(copy)) await root.removeEntry(name).catch(() => {}); // félbemaradt; ami épp készül, azt a böngésző nem engedi
      const id = MADE.exec(name)?.[1];
      // A félbemaradt képernyőfelvétel nyers fájlja is mehet; amelyik épp készül, azt a böngésző nem engedi törölni.
      if (id ? !used.has(id) : /^felvetel-.+\.render$/.test(name)) await root.removeEntry(name).catch(() => {});
    }
  } catch {
    // Privát ablakban nincs ilyen tárhely.
  }
}

/** Egy importált projekt fájlja (például a zenéje), hogy a megnyitás ugyanúgy megtalálja, mint egy itt készültét. */
export async function storeFile(id: string, file: File) {
  const transaction = (await open()).transaction('files', 'readwrite');
  transaction.objectStore('files').put(file, id);
  await finished(transaction);
}

type Kind = (LibraryItem | StyleItem)['kind'];
const AUTO_KEY = 'cutkit-magatol';
function autoSwitches(): Partial<Record<Kind, boolean>> {
  try {
    return JSON.parse(localStorage.getItem(AUTO_KEY) ?? '{}');
  } catch {
    return {};
  }
}

/** Magától bekerüljön-e új videóba. Külön tároljuk, mert egy pipáért nem érdemes az egész fájlt újraírni, és így azonnal megmarad. */
export function setAuto(kind: Kind, on: boolean) {
  localStorage.setItem(AUTO_KEY, JSON.stringify({ ...autoSwitches(), [kind]: on }));
}

export const allItems = async () => {
  const items = await result((await open()).transaction('library').objectStore('library').getAll() as IDBRequest<(LibraryItem | StyleItem)[]>);
  const switches = autoSwitches();
  return items.map((item) => ({ ...item, auto: switches[item.kind] ?? item.auto }));
};

export const loadLibrary = async (): Promise<LibraryItem[]> => (await allItems()).filter((item) => item.kind !== 'style');
export const loadStyle = async (): Promise<StyleItem | null> => (await allItems()).find((item) => item.kind === 'style') ?? null;

export async function saveStyle(style: StyleItem) {
  const transaction = (await open()).transaction('library', 'readwrite');
  transaction.objectStore('library').put(style);
  await finished(transaction);
  setAuto(style.kind, style.auto);
}

export async function saveLibraryItem(item: LibraryItem) {
  if (item.file.size > COPY_LIMIT) throw new Error('Ez a fájl túl nagy. Az intró és az outró legfeljebb 200 MB lehet; ments ki belőle egy rövid részt, és azt válaszd.');
  const transaction = (await open()).transaction('library', 'readwrite');
  transaction.objectStore('library').put(item);
  await finished(transaction);
  setAuto(item.kind, item.auto);
}

export async function removeLibraryItem(kind: LibraryItem['kind'] | 'style') {
  const transaction = (await open()).transaction('library', 'readwrite');
  transaction.objectStore('library').delete(kind);
  await finished(transaction);
}
