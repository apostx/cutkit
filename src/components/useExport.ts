import { useEffect, useRef, useState } from 'react';
import type { Enhance } from '../audio/enhance';
import { isPhone } from '../device';
import { ExportCanceled, clearStoredExports, startExport, type Destination, type RunningExport } from '../export/client';
import type { MusicTrack } from '../export/audio';
import type { PreciseSettings } from '../export/run';
import { formatBytes } from '../model/format';
import { clipLength, mainSourceId } from '../model/timeline';
import type { Segment, Source } from '../model/types';
import type { PlacedCover } from '../model/covers';
import { placeDissolves } from '../model/dissolves';
import type { PlacedLogo } from '../model/logo';
import type { PlacedInsert } from '../model/inserts';
import type { PlacedSound } from '../model/sounds';
import type { PlacedTitle } from '../model/titles';
import type { Zoom } from '../model/zoom';
import { renderTitles } from '../picture/titles';

export type Stage =
  | { name: 'setup'; error?: string }
  | { name: 'running'; step: 'picture' | 'sound' | 'video'; done: number; total: number; startedAt: number }
  | { name: 'saved'; file: File | null; fileName: string };

export interface ExportRequest {
  segments: Segment[];
  sources: Map<string, Source>;
  fileName: string;
  /** Várható méret bájtban. */
  estimate: number;
  precise: PreciseSettings | null;
  smart: boolean;
  enhance: Enhance | null;
  picture: boolean;
  zoom: Zoom | null;
  music: MusicTrack | null;
  titles: PlacedTitle[];
  inserts: PlacedInsert[];
  covers: PlacedCover[];
  logo: PlacedLogo | null;
  sounds: PlacedSound[];
}

interface SaveFilePicker {
  showSaveFilePicker?: (options: unknown) => Promise<FileSystemFileHandle>;
}

/** Név, méret és módosítás alapján: a kiválasztott cél az egyik eredeti videó-e? */
async function isSameFile(handle: FileSystemFileHandle, file: File) {
  const existing = await handle.getFile();
  return existing.size > 0 && existing.name === file.name && existing.size === file.size && existing.lastModified === file.lastModified;
}

/** Hová kerüljön a videó? Null, ha a felhasználó meggondolta magát. */
async function chooseDestination({ fileName, estimate, segments, sources }: ExportRequest): Promise<Destination | null> {
  const picker = (window as SaveFilePicker).showSaveFilePicker;
  if (picker && !isPhone()) {
    let handle: FileSystemFileHandle;
    try {
      handle = await picker.call(window, {
        suggestedName: fileName,
        types: [{ description: 'MP4 videó', accept: { 'video/mp4': ['.mp4'] } }],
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
  if (!navigator.storage?.getDirectory) {
    throw new Error('Ez a böngésző nem ad tárhelyet a mentéshez. Privát ablak helyett nyisd meg normál ablakban, vagy frissítsd a böngészőt.');
  }
  await clearStoredExports();
  const { quota = Infinity, usage = 0 } = await navigator.storage.estimate();
  if (estimate > quota - usage) {
    throw new Error(`Ehhez kb. ${formatBytes(estimate)} hely kell, de a böngésző csak ${formatBytes(Math.max(0, quota - usage))}-ot ad. Szabadíts fel tárhelyet, vagy válassz kisebb felbontást.`);
  }
  return { kind: 'storage', name: fileName };
}

/** A mentés menete: célfájl, futás, folyamatjelzés, kész fájl. */
export function useExport() {
  const running = useRef<RunningExport | null>(null);
  const [stage, setStage] = useState<Stage>({ name: 'setup' });

  const busy = stage.name === 'running';
  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);

  const run = async (request: ExportRequest) => {
    const destination = await chooseDestination(request);
    if (!destination) return;
    const { picture, enhance, segments } = request;
    const total = segments.reduce((sum, s) => sum + clipLength(s), 0);
    const startedAt = performance.now();
    let videoStartedAt: number | null = null;
    setStage({ name: 'running', step: picture ? 'picture' : enhance || request.music ? 'sound' : 'video', done: 0, total, startedAt });
    // Ne aludjon el a képernyő mentés közben: telefonon az leállítaná.
    const lock = await navigator.wakeLock?.request('screen').catch(() => null);
    try {
      // A szöveg képe itt készül, mert a betűtípusok a munkaszálban nem érhetők el.
      const size = request.precise ?? request.sources.get(mainSourceId(segments))!;
      const titles = await renderTitles(request.titles, size.width, size.height);
      const job = startExport({
        ...request,
        titles,
        inserts: [...request.inserts.map(({ from, to, insert: { mediaId, place, start } }) => {
          const { file, still = false } = request.sources.get(mediaId)!;
          return { from, to, place, start, file, still };
        }), ...(request.logo ? [{
          ...request.logo.range, place: request.logo.place, start: 0, still: true, logo: request.logo, file: request.sources.get(request.logo.mediaId)!.file,
        }] : [])],
        ghosts: placeDissolves(segments).map((ghost) => ({ ...ghost, file: ghost.sourceId ? request.sources.get(ghost.sourceId)!.file : null })),
        sounds: [...request.sounds.map(({ from, to, item }) => (
          { from, to, start: item.start, file: request.sources.get(item.mediaId)!.file, gain: item.gain, duck: item.kind === 'voice' })),
        ...request.inserts.filter(({ insert }) => insert.sound).map(({ from, to, insert: { mediaId, start } }) => (
          { from, to, start, file: request.sources.get(mediaId)!.file, gain: 1 }))],
        destination,
        onAnalysis: (step, ratio) => setStage({ name: 'running', step, done: ratio, total: 1, startedAt }),
        onProgress: (done, all) => {
          videoStartedAt ??= performance.now();
          setStage({ name: 'running', step: 'video', done, total: all, startedAt: videoStartedAt });
        },
      });
      running.current = job;
      const file = await job.result;
      setStage({ name: 'saved', file, fileName: destination.kind === 'file' ? destination.handle.name : request.fileName });
    } finally {
      running.current = null;
      void lock?.release();
    }
  };

  return {
    stage,
    start: (request: ExportRequest) => {
      run(request).catch((error) => setStage({ name: 'setup', error: error instanceof ExportCanceled ? undefined : (error as Error).message }));
    },
    cancel: () => running.current?.cancel(),
    /** Nem videó, hanem már kész fájl (pl. bélyegkép) átadása. */
    finish: (file: File) => setStage({ name: 'saved', file, fileName: file.name }),
    reset: () => setStage({ name: 'setup' }),
  };
}
