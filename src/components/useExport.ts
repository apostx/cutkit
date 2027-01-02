import { useEffect, useRef, useState } from 'react';
import type { Enhance } from '../audio/enhance';
import { isPhone } from '../device';
import { MEMORY_ROOM, ownFolder, roomLeft } from '../project/disk';
import { ExportCanceled, ExportFailed, clearStoredExports, ownDestination, startExport, type Destination, type RunningExport } from '../export/client';
import type { MusicTrack } from '../export/audio';
import type { PreciseSettings } from '../export/run';
import { formatBytes } from '../model/format';
import { clipLength, mainSourceId } from '../model/timeline';
import type { Segment, Source } from '../model/types';
import type { PlacedCover } from '../model/covers';
import type { Matrix34 } from '../model/grade';
import { isMoving, placeDissolves } from '../model/dissolves';
import type { PlacedLogo } from '../model/logo';
import type { PlacedInsert } from '../model/inserts';
import { duckOf, type PlacedSound } from '../model/sounds';
import type { PlacedTitle } from '../model/titles';
import type { Zoom } from '../model/zoom';
import type { PlacedMove } from '../model/focus';
import type { ProgressBar } from '../picture/bar';
import type { WaveStore } from '../media/waves';
import { fullLevels, type SoundWave } from '../model/wave';
import { tighten } from '../model/limit';
import { renderTitles } from '../picture/titles';
import { noteProblem } from '../log';
import { countSave } from './tools';

export type Stage =
  | { name: 'setup'; error?: string }
  | { name: 'running'; step: 'picture' | 'sound' | 'video'; done: number; total: number; startedAt: number; /** Többnél: hányadik készül. */ part: string | null }
  | { name: 'saved'; items: SavedItem[] };

/** `file` null, ha közvetlenül a kiválasztott helyre ment. */
export interface SavedItem {
  file: File | null;
  name: string;
  /** Csak hang. */
  sound?: boolean;
}

export interface ExportRequest {
  segments: Segment[];
  sources: Map<string, Source>;
  fileName: string;
  /** Várható méret bájtban. */
  estimate: number;
  precise: PreciseSettings | null;
  /** Ha a gyors mentés menet közben mégsem menne, ezekkel újrakódolva készül el. */
  spare?: PreciseSettings;
  /** Ekkora lehet a fájl, bájtban; ha a kódoló túllövi, kisebbel újrakezdjük. */
  limit?: number;
  /** Csak a hang, kép nélkül. */
  soundOnly?: boolean;
  /** Nézőpéldány, az idővel a képen. */
  stamp?: boolean;
  smart: boolean;
  enhance: Enhance | null;
  picture: boolean;
  zoom: Zoom | null;
  look: string | null;
  grades: Record<string, Matrix34>;
  focuses: PlacedMove[];
  wave: { look: SoundWave; waves: WaveStore } | null;
  blurEdges: boolean;
  bar: ProgressBar | null;
  music: MusicTrack | null;
  titles: PlacedTitle[];
  inserts: PlacedInsert[];
  covers: PlacedCover[];
  logo: PlacedLogo | null;
  sounds: PlacedSound[];
}

interface SaveFilePicker {
  showSaveFilePicker?: (options: unknown) => Promise<FileSystemFileHandle>;
  showDirectoryPicker?: (options: unknown) => Promise<FileSystemDirectoryHandle>;
}

/** Név, méret és módosítás alapján: a kiválasztott cél az egyik eredeti videó-e? */
async function isSameFile(handle: FileSystemFileHandle, file: File) {
  const existing = await handle.getFile();
  return existing.size > 0 && existing.name === file.name && existing.size === file.size && existing.lastModified === file.lastModified;
}

/** Szabad név a mappában: meglévő fájlt nem írunk felül. */
async function freeName(folder: FileSystemDirectoryHandle, name: string): Promise<string> {
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? name : name.replace(/(\.\w+)$/, ` (${n})$1`);
    try {
      await folder.getFileHandle(candidate);
    } catch (error) {
      if ((error as DOMException).name === 'NotFoundError') return candidate;
      if ((error as DOMException).name !== 'TypeMismatchError') throw error;
    }
  }
}

/** Több fájl helye: gépen egy mappa, máshol a böngésző tárhelye. Null, ha a felhasználó meggondolta magát. */
async function chooseDestinations(requests: readonly ExportRequest[]): Promise<{ videos: (() => Promise<Destination>)[]; /** Egy már kész, kicsi fájl elhelyezése. */ keep: (file: File) => Promise<SavedItem> } | null> {
  const picker = (window as SaveFilePicker).showDirectoryPicker;
  if (picker && !isPhone()) {
    try {
      const folder = await picker.call(window, { mode: 'readwrite' });
      // A fájl csak a sorra kerüléskor jön létre, így megszakításnál nem maradnak üres fájlok.
      const place = async (name: string) => folder.getFileHandle(await freeName(folder, name), { create: true });
      return {
        videos: requests.map(({ fileName }) => async () => ({ kind: 'file', handle: await place(fileName) })),
        keep: async (file) => {
          const handle = await place(file.name);
          const stream = await handle.createWritable();
          await stream.write(file);
          await stream.close();
          return { file: null, name: handle.name };
        },
      };
    } catch (error) {
      if ((error as DOMException).name === 'AbortError') return null;
      throw error;
    }
  }
  const estimate = requests.reduce((sum, r) => sum + r.estimate, 0);
  await prepareStorage(estimate);
  return { videos: requests.map(({ fileName }) => () => ownDestination(fileName)), keep: async (file) => ({ file, name: file.name }) };
}

/** Van-e hely a tárban, vagy ha nincs tár (privát ablak), elfér-e a memóriában. */
async function prepareStorage(estimate: number) {
  if (!(await ownFolder())) {
    if (estimate > MEMORY_ROOM) throw new Error(`Ebben az ablakban a böngésző nem ad tárhelyet, a memóriában pedig legfeljebb kb. ${formatBytes(MEMORY_ROOM)} fér el; ehhez ${formatBytes(estimate)} kellene. Nyisd meg az oldalt rendes, nem privát ablakban.`);
    return;
  }
  await clearStoredExports();
  const room = await roomLeft();
  if (estimate > room) {
    throw new Error(`Ehhez kb. ${formatBytes(estimate)} hely kell, de a böngésző csak ${formatBytes(room)}-ot ad. Szabadíts fel tárhelyet, vagy válassz kisebb felbontást.`);
  }
}

/** Hová kerüljön a videó? Null, ha a felhasználó meggondolta magát. */
async function chooseDestination({ fileName, estimate, segments, sources }: ExportRequest): Promise<Destination | null> {
  const picker = (window as SaveFilePicker).showSaveFilePicker;
  if (picker && !isPhone()) {
    let handle: FileSystemFileHandle;
    try {
      handle = await picker.call(window, {
        suggestedName: fileName,
        types: [fileName.endsWith('.m4a') ? { description: 'Hangfájl', accept: { 'audio/mp4': ['.m4a'] } } : { description: 'MP4 videó', accept: { 'video/mp4': ['.mp4'] } }],
      });
    } catch (error) {
      if ((error as DOMException).name === 'AbortError') return null;
      throw error;
    }
    for (const id of new Set(segments.map((s) => s.sourceId))) {
      if (await isSameFile(handle, sources.get(id)!.file)) {
        throw new Error('Az eredeti videót nem lehet felülírni, amíg dolgozol vele. Adj meg másik fájlnevet.');
      }
    }
    return { kind: 'file', handle };
  }
  await prepareStorage(estimate);
  return ownDestination(fileName);
}

/** A mentés menete: célfájl, futás, folyamatjelzés, kész fájl. */
export function useExport(/** Elkészült egy nézőpéldány. */ onStamped?: (segments: Segment[]) => void) {
  const running = useRef<RunningExport | null>(null);
  const [stage, setStage] = useState<Stage>({ name: 'setup' });

  const busy = stage.name === 'running';
  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);

  const run = async (requests: ExportRequest[], extras?: () => Promise<File[]>) => {
    let destinations: (() => Promise<Destination>)[] | null;
    let keep: ((file: File) => Promise<SavedItem>) | null = null;
    if (requests.length === 1 && !extras) {
      const only = await chooseDestination(requests[0]);
      destinations = only && [async () => only];
    } else {
      const chosen = await chooseDestinations(requests);
      destinations = chosen?.videos ?? null;
      keep = chosen?.keep ?? null;
    }
    if (!destinations) return;
    // Ne aludjon el a képernyő mentés közben: telefonon az leállítaná.
    const lock = await navigator.wakeLock?.request('screen').catch(() => null);
    try {
      const items: SavedItem[] = [];
      for (const [i, request] of requests.entries()) {
        items.push(await make(request, await destinations[i](), requests.length > 1 ? `${i + 1}/${requests.length}` : null));
      }
      for (const file of (await extras?.()) ?? []) items.push(await keep!(file));
      setStage({ name: 'saved', items });
    } finally {
      void lock?.release();
    }
  };

  const make = async (request: ExportRequest, destination: Destination, part: string | null, attempt = 1): Promise<SavedItem> => {
    const { picture, enhance, segments } = request;
    const total = segments.reduce((sum, s) => sum + clipLength(s), 0);
    const startedAt = performance.now();
    let videoStartedAt: number | null = null;
    setStage({ name: 'running', step: picture ? 'picture' : enhance || request.music ? 'sound' : 'video', done: 0, total, startedAt, part });
    try {
      // A szöveg képe itt készül, mert a betűtípusok a munkaszálban nem érhetők el.
      const size = request.precise ?? request.sources.get(mainSourceId(segments))!;
      const titles = await renderTitles(request.titles, size.width, size.height);
      const { wave } = request;
      const job = startExport({
        ...request,
        titles,
        wave: wave && !request.soundOnly ? { look: wave.look, levels: await fullLevels(segments, request.sources, wave.waves) } : null,
        inserts: [...request.inserts.map(({ from, to, part, speed, insert: { id, mediaId, place, spot, start } }) => {
          const { file, still = false } = request.sources.get(mediaId)!;
          return { from, to, place, ...(spot && { spot }), start, file, still, ...(speed && { speed }), ...(part && { group: id }) };
        }), ...(request.logo ? [{
          ...request.logo.range, place: request.logo.place, start: 0, still: true, logo: request.logo, file: request.sources.get(request.logo.mediaId)!.file,
        }] : [])],
        ghosts: placeDissolves(segments).map((ghost) => ({ ...ghost, file: ghost.sourceId ? request.sources.get(ghost.sourceId)!.file : null, ...(isMoving(ghost) && { baseFile: request.sources.get(ghost.base.sourceId)!.file }) })),
        sounds: [...request.sounds.map(({ from, to, item }) => (
          { from, to, start: item.start, file: request.sources.get(item.mediaId)!.file, gain: item.gain, duck: duckOf(item) })),
        ...request.inserts.filter(({ insert }) => insert.sound).map(({ from, to, insert: { mediaId, start } }) => (
          { from, to, start, file: request.sources.get(mediaId)!.file, gain: 1 }))],
        destination,
        onAnalysis: (step, ratio) => setStage({ name: 'running', step, done: ratio, total: 1, startedAt, part }),
        onProgress: (done, all) => {
          videoStartedAt ??= performance.now();
          setStage({ name: 'running', step: 'video', done, total: all, startedAt: videoStartedAt, part });
        },
      });
      running.current = job;
      const file = await job.result;
      countSave();
      if (request.stamp) onStamped?.(request.segments);
      const { limit, precise } = request;
      const bytes = (file ?? (destination.kind === 'file' ? await destination.handle.getFile() : null))?.size ?? 0;
      if (limit && precise && bytes > limit && attempt < 4) {
        return await make({ ...request, precise: tighten(precise, limit / bytes) }, destination, `${attempt + 1}. próba, hogy beleférjen`, attempt + 1);
      }
      return { file, name: destination.kind === 'file' ? destination.handle.name : request.fileName, ...(request.soundOnly && { sound: true }) };
    } catch (error) {
      if (request.precise || !request.spare || !(error instanceof ExportFailed)) throw error;
      noteProblem('gyors mentés', error);
      return await make({ ...request, precise: request.spare, smart: false }, destination, [part, 'gyorsan nem ment, újrakódolom'].filter(Boolean).join(' · '));
    } finally {
      running.current = null;
    }
  };

  return {
    stage,
    /** `extras`: a videók után elkészülő kis fájlok (felirat, bélyegkép), amik melléjük kerülnek. */
    start: (request: ExportRequest | ExportRequest[], extras?: () => Promise<File[]>) => {
      run([request].flat(), extras).catch((error) => {
        if (!(error instanceof ExportCanceled)) noteProblem('mentés', error);
        setStage({ name: 'setup', error: error instanceof ExportCanceled ? undefined : (error as Error).message });
      });
    },
    cancel: () => running.current?.cancel(),
    /** Nem videó, hanem már kész fájl (pl. bélyegkép) átadása. */
    finish: (...files: File[]) => setStage({ name: 'saved', items: files.map((file) => ({ file, name: file.name })) }),
    reset: () => setStage({ name: 'setup' }),
  };
}
