import { neededFolder, ownFolder } from '../project/disk';
import type { Enhance } from '../audio/enhance';
import type { Pcm, PlacedSegment } from '../audio/pcm';
import type { Alignment } from '../audio/align';
import type { Talkers } from '../audio/talkers';
import type { Song, Speech } from '../audio/music';
import type { SourceFile } from '../media/open';
import type { Blooper } from '../audio/bloopers';
import type { Range } from '../audio/silence';
import type { PlacedMove } from '../model/focus';
import type { WarpKind } from '../model/warp';
import type { SmoothJob } from './smooth';
import type { ProgressBar } from '../picture/bar';
import type { Checkup } from '../model/check';
import type { Inspection } from '../model/advice';
import { lutOf } from '../model/looks';
import type { Lut } from '../model/lut';
import type { Region } from '../picture/follow';
import type { Nudge, Strength } from '../picture/steady';
import type { Segment, Source } from '../model/types';
import type { Zoom } from '../model/zoom';
import type { TitleRaster } from '../picture/titles';
import type { MusicTrack } from './audio';
import type { SoundJob } from '../audio/mix';
import type { PlacedCover } from '../model/covers';
import type { GhostJob, InsertJob } from './reel';
import type { GrainStrength } from '../picture/grain';
import type { Matrix34 } from '../model/grade';
import type { BehindJob, KeyJob, MatteJob, PreciseSettings, SplitJob, SteadyJob, WaveJob } from './run';

export type Destination =
  /** Közvetlenül a kiválasztott fájlba ír (asztali Chrome, Edge). */
  | { kind: 'file'; handle: FileSystemFileHandle }
  /** A böngésző saját tárhelyére ír, onnan lehet letölteni vagy megosztani (telefon, Safari, Firefox). */
  | { kind: 'storage'; name: string }
  /** A memóriában készül, mert nincs tárhely (privát ablak); csak akkora lehet, ami ott elfér. */
  | { kind: 'memory'; name: string };

/** Ahol van tárhely, oda, máshol a memóriába. */
export const ownDestination = async (name: string): Promise<Destination> => ({ kind: (await ownFolder()) ? 'storage' : 'memory', name });

export interface ExportJob {
  type: 'export';
  segments: Segment[];
  files: ({ id: string } & SourceFile)[];
  destination: Destination;
  precise: PreciseSettings | null;
  smart: boolean;
  reverse?: boolean;
  soundOnly?: boolean;
  focuses?: PlacedMove[];
  wave?: WaveJob | null;
  blurEdges?: boolean;
  bar?: ProgressBar | null;
  stamp?: boolean;
  warp?: WarpKind;
  smooth?: SmoothJob;
  steady?: SteadyJob | null;
  key?: KeyJob | null;
  matte?: MatteJob | null;
  behind?: BehindJob | null;
  grain?: GrainStrength | null;
  split?: SplitJob | null;
  grades?: Record<string, Matrix34> | null;
  enhance: Enhance | null;
  picture: boolean;
  zoom: Zoom | null;
  look?: string | null;
  /** Ha a stílus egy betöltött színfájl. */
  lut?: Lut;
  music: MusicTrack | null;
  titles: TitleRaster[];
  inserts: InsertJob[];
  covers: PlacedCover[];
  ghosts: GhostJob[];
  sounds: SoundJob[];
  /** Mikor beszélnek, ha ezt nem a felvételekből kell megtudni: ilyenkor halkul a zene. */
  speech?: Range[];
}

export interface PreviewJob {
  type: 'preview';
  /** Az első `seconds` másodpercet kell meghallgathatóvá tenni; a többi csak a méréshez kell. */
  sound: PlacedSegment[];
  seconds: number;
  files: ({ id: string } & SourceFile)[];
  enhance: Enhance;
}

export interface SilenceJob {
  /** Szünetek, vagy tapssal megjelölt bakik keresése. */
  type: 'silence' | 'bloopers';
  sound: PlacedSegment[];
  files: ({ id: string } & SourceFile)[];
}

/** Háttérzenéhez: egy zene hangereje és hossza, vagy a beszéd helye egy felvételben. */
export interface MeasureJob {
  type: 'song' | 'speech' | 'beats';
  file: File;
  dub?: SourceFile['dub'];
}

/** Egy kijelölt részlet követése a képen, a megadott pillanattól mindkét irányba, [from, to) között. */
export interface FollowJob {
  type: 'follow';
  file: File;
  from: number;
  to: number;
  time: number;
  /** A részlet közepe és mérete a kép arányában. */
  region: Region;
}

export interface FollowedPoint {
  time: number;
  x: number;
  y: number;
  scale: number;
}

/** Mentés előtti átnézés: fekete kép, hosszú csend, torz hang. */
export interface CheckJob {
  type: 'checkup';
  segments: Segment[];
  files: ({ id: string } & SourceFile)[];
}

/** Gyors ránézés egy felvételre, rövid mintákból: miben lehetne segíteni? */
export interface InspectJob {
  type: 'inspect';
  file: { id: string } & SourceFile;
  picture: Range[];
  sound: Range[];
}

/** A kamera remegésének mérése egy darabon. */
export interface MotionJob {
  type: 'motion';
  file: File;
  from: number;
  to: number;
  strength: Strength;
}

/** Jelenetváltások keresése a képen. */
export interface SceneJob {
  type: 'scenes';
  segments: Segment[];
  files: ({ id: string } & SourceFile)[];
}

/** Mikor mozdul meg a kép; a darabok közti váltást nem nézi. */
export interface StirJob {
  type: 'stirs';
  segments: Segment[];
  files: ({ id: string } & SourceFile)[];
}
export type Stir = SceneCut;

export interface SceneCut {
  sourceId: string;
  time: number;
}

/** Külön mikrofon hangjának igazítása a videóhoz. */
export interface AlignJob {
  type: 'align';
  video: File;
  external: File;
}

export interface StoreJob {
  type: 'store';
  name: string;
  file: Blob;
}

/** Két, már összeigazított kamera: mikor melyik elé ülő ember beszél. */
export interface TalkersJob {
  type: 'talkers';
  first: File;
  second: File;
  offset: number;
}

export interface SoundPreview {
  before: Pcm;
  after: Pcm;
}

export type WorkerMessage =
  | { type: 'analysis'; step?: 'picture' | 'sound'; ratio: number }
  | { type: 'preview'; preview: SoundPreview }
  | ({ type: 'silence' } & Silences)
  | { type: 'bloopers'; bloopers: Blooper[] }
  | { type: 'song'; song: Song }
  | { type: 'speech'; speech: Speech }
  | { type: 'align'; alignment: Alignment }
  | { type: 'talkers'; talkers: Talkers }
  | { type: 'progress'; done: number; total: number }
  | { type: 'scenes'; cuts: SceneCut[] }
  | { type: 'stirs'; stirs: Stir[] }
  | { type: 'beats'; beats: number[] }
  | { type: 'follow'; points: FollowedPoint[] }
  | { type: 'motion'; plan: Nudge[] }
  | { type: 'checkup'; checkup: Checkup }
  | { type: 'inspection'; inspection: Inspection }
  /** `file`: ha a memóriában készült. */
  | { type: 'done'; file?: Blob }
  /** `final`: más módon újrapróbálva sem menne (elfogyott a hely, eltűnt a fájl). */
  | { type: 'error'; message: string; final?: boolean };

export interface RunningExport {
  /** A kész fájl, vagy null, ha közvetlenül lemezre ment. */
  result: Promise<File | null>;
  cancel(): void;
}

export class ExportCanceled extends Error {}
/** A mentés módja nem vált be itt; egy másik még sikerülhet. */
export class ExportFailed extends Error {}

const startWorker = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
const fileOf = ({ file, dub }: Source): SourceFile => ({ file, ...(dub && { dub: { file: dub.file, offset: dub.offset } }) });
export const filesOf = (used: { sourceId: string }[], sources: Map<string, Source>) =>
  [...new Set(used.map((s) => s.sourceId))].map((id) => ({ id, ...fileOf(sources.get(id)!) }));

export interface ExportSettings {
  segments: Segment[];
  sources: Map<string, Source>;
  destination: Destination;
  precise: PreciseSettings | null;
  smart: boolean;
  reverse?: boolean;
  soundOnly?: boolean;
  focuses?: PlacedMove[];
  wave?: WaveJob | null;
  blurEdges?: boolean;
  bar?: ProgressBar | null;
  stamp?: boolean;
  warp?: WarpKind;
  smooth?: SmoothJob;
  steady?: SteadyJob | null;
  key?: KeyJob | null;
  matte?: MatteJob | null;
  behind?: BehindJob | null;
  grain?: GrainStrength | null;
  split?: SplitJob | null;
  grades?: Record<string, Matrix34> | null;
  enhance: Enhance | null;
  picture: boolean;
  zoom: Zoom | null;
  look?: string | null;
  music: MusicTrack | null;
  titles: TitleRaster[];
  inserts: InsertJob[];
  covers: PlacedCover[];
  ghosts: GhostJob[];
  sounds: SoundJob[];
  speech?: Range[];
  onProgress: (done: number, total: number) => void;
  onAnalysis: (step: 'picture' | 'sound', ratio: number) => void;
}

export function startExport({ segments, sources, destination, precise, smart, reverse, soundOnly, focuses, wave, blurEdges, bar, stamp, warp, smooth, steady, key, matte, behind, grain, split, grades, enhance, picture, zoom, look, music, titles, inserts, covers, ghosts, sounds, speech, onProgress, onAnalysis }: ExportSettings): RunningExport {
  const worker = startWorker();
  let cancel = () => {};
  const result = new Promise<File | null>((resolve, reject) => {
    let canceled = false;
    cancel = () => {
      canceled = true;
      worker.postMessage('cancel');
    };
    worker.onmessage = async ({ data }: MessageEvent<WorkerMessage>) => {
      if (data.type === 'progress') return onProgress(data.done, data.total);
      if (data.type === 'analysis') return onAnalysis(data.step ?? 'sound', data.ratio);
      worker.terminate();
      if (data.type === 'error') return reject(canceled ? new ExportCanceled() : data.final ? new Error(data.message) : new ExportFailed(data.message));
      if (destination.kind === 'file') return resolve(null);
      try {
        const stored = data.type === 'done' && data.file ? data.file : await (await (await neededFolder()).getFileHandle(destination.name)).getFile();
        resolve(new File([stored], destination.name, { type: soundOnly ? 'audio/mp4' : 'video/mp4' }));
      } catch (error) {
        reject(error);
      }
    };
    worker.onerror = (event) => {
      worker.terminate();
      reject(new Error(event.message || 'A mentés váratlanul leállt.'));
    };
  });
  const files = filesOf(segments, sources);
  worker.postMessage({ type: 'export', segments, files, destination, precise, smart, reverse, soundOnly, focuses, wave, blurEdges, bar, stamp, warp, smooth, steady, key, matte, behind, grain, split, grades, enhance, picture, zoom, look, lut: lutOf(look), music, titles, inserts, covers, ghosts, sounds, speech } satisfies ExportJob);
  return { result, cancel };
}

/** Egy rövid háttérfeladat: elküldi, megvárja a választ, és megszakításkor leállítja a szálat. */
function ask<T>(job: PreviewJob | SilenceJob | MeasureJob | AlignJob | TalkersJob | StoreJob | SceneJob | StirJob | FollowJob | MotionJob | CheckJob | InspectJob, signal: AbortSignal, onMessage: (message: WorkerMessage, resolve: (value: T) => void) => void) {
  const worker = startWorker();
  return new Promise<T>((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
    worker.onmessage = ({ data }: MessageEvent<WorkerMessage>) => {
      if (data.type === 'error') reject(new Error(data.message));
      else onMessage(data, resolve);
    };
    worker.onerror = (event) => reject(new Error(event.message || 'A hang feldolgozása leállt.'));
    worker.postMessage(job);
  }).finally(() => worker.terminate());
}

/** Rövid részlet az eredeti és a javított hangból, ugyanazzal a feldolgozással, mint a mentés. */
export const previewSound = (
  sound: PlacedSegment[], seconds: number, sources: Map<string, Source>, enhance: Enhance, signal: AbortSignal,
) => ask<SoundPreview>({ type: 'preview', sound, seconds, files: filesOf(sound, sources), enhance }, signal, (message, resolve) => {
  if (message.type === 'preview') resolve(message.preview);
});

/** A szünetek helye az idősávon. */
export interface Silences {
  silences: Range[];
  /** Olyan közel van a zaj a beszédhez, hogy érdemes csökkenteni. */
  noisy: boolean;
}

export const detectSilences = (
  sound: PlacedSegment[], sources: Map<string, Source>, signal: AbortSignal, onProgress: (ratio: number) => void,
) => ask<Silences>({ type: 'silence', sound, files: filesOf(sound, sources) }, signal, (message, resolve) => {
  if (message.type === 'silence') resolve({ silences: message.silences, noisy: message.noisy });
  else if (message.type === 'analysis') onProgress(message.ratio);
});

/** A tapssal megjelölt bakik az idősávon. */
export const detectBloopers = (
  sound: PlacedSegment[], sources: Map<string, Source>, signal: AbortSignal, onProgress: (ratio: number) => void,
) => ask<Blooper[]>({ type: 'bloopers', sound, files: filesOf(sound, sources) }, signal, (message, resolve) => {
  if (message.type === 'bloopers') resolve(message.bloopers);
  else if (message.type === 'analysis') onProgress(message.ratio);
});

export const checkVideo = (segments: Segment[], sources: Map<string, Source>, signal: AbortSignal, onProgress: (ratio: number) => void) =>
  ask<Checkup>({ type: 'checkup', segments, files: filesOf(segments, sources) }, signal, (message, resolve) => {
    if (message.type === 'checkup') resolve(message.checkup);
    else if (message.type === 'analysis') onProgress(message.ratio);
  });

export const inspectSource = (source: Source, windows: Pick<InspectJob, 'picture' | 'sound'>, signal: AbortSignal, onProgress: (ratio: number) => void) =>
  ask<Inspection>({ type: 'inspect', file: { id: source.id, ...fileOf(source) }, ...windows }, signal, (message, resolve) => {
    if (message.type === 'inspection') resolve(message.inspection);
    else if (message.type === 'analysis') onProgress(message.ratio);
  });

export const measureMotion = (job: Omit<MotionJob, 'type'>, signal: AbortSignal, onProgress: (ratio: number) => void) =>
  ask<Nudge[]>({ type: 'motion', ...job }, signal, (message, resolve) => {
    if (message.type === 'motion') resolve(message.plan);
    else if (message.type === 'analysis') onProgress(message.ratio);
  });

export const followRegion = (job: Omit<FollowJob, 'type'>, signal: AbortSignal, onProgress: (ratio: number) => void) =>
  ask<FollowedPoint[]>({ type: 'follow', ...job }, signal, (message, resolve) => {
    if (message.type === 'follow') resolve(message.points);
    else if (message.type === 'analysis') onProgress(message.ratio);
  });

export const detectScenes = (segments: Segment[], sources: Map<string, Source>, signal: AbortSignal, onProgress: (ratio: number) => void) => {
  const wanted = segments.filter((s) => !s.fixed && !s.freeze);
  return ask<SceneCut[]>({ type: 'scenes', segments: wanted, files: filesOf(wanted, sources) }, signal, (message, resolve) => {
    if (message.type === 'scenes') resolve(message.cuts);
    else if (message.type === 'analysis') onProgress(message.ratio);
  });
};

export const findStirs = (segments: Segment[], sources: Map<string, Source>, signal: AbortSignal, onProgress: (ratio: number) => void) => {
  const wanted = segments.filter((s) => !s.fixed && !s.freeze);
  return ask<Stir[]>({ type: 'stirs', segments: wanted, files: filesOf(wanted, sources) }, signal, (message, resolve) => {
    if (message.type === 'stirs') resolve(message.stirs);
    else if (message.type === 'analysis') onProgress(message.ratio);
  });
};

/** Egy zene ütemei, másodpercben a fájl elejétől; üres, ha nincs egyenletes ritmusa. */
export const findBeats = (file: File, signal: AbortSignal) => ask<number[]>({ type: 'beats', file }, signal, (message, resolve) => {
  if (message.type === 'beats') resolve(message.beats);
});

export const measureSong = (file: File, signal: AbortSignal) => ask<Song>({ type: 'song', file }, signal, (message, resolve) => {
  if (message.type === 'song') resolve(message.song);
});

/** Mikor beszélnek a felvételben; a zene ezeken a részeken halkul le. */
export const measureSpeech = (source: Source, signal: AbortSignal, onProgress: (ratio: number) => void) =>
  ask<Speech>({ type: 'speech', ...fileOf(source) }, signal, (message, resolve) => {
    if (message.type === 'speech') resolve(message.speech);
    else if (message.type === 'analysis') onProgress(message.ratio);
  });

export const alignSound = (video: File, external: File, signal: AbortSignal, onProgress: (ratio: number) => void) =>
  ask<Alignment>({ type: 'align', video, external }, signal, (message, resolve) => {
    if (message.type === 'align') resolve(message.alignment);
    else if (message.type === 'analysis') onProgress(message.ratio);
  });

/** `offset`: a második felvétel ennyivel tart később. Null, ha nem lehet megkülönböztetni a beszélőket. */
export const listenTalkers = (first: File, second: File, offset: number, signal: AbortSignal, onProgress: (ratio: number) => void) =>
  ask<Talkers>({ type: 'talkers', first, second, offset }, signal, (message, resolve) => {
    if (message.type === 'talkers') resolve(message.talkers);
    else if (message.type === 'analysis') onProgress(message.ratio);
  });

/** Egy kész fájl eltétele a böngésző tárába egy munkaszálból; ott minden böngésző tud írni. */
export const storeMade = (name: string, file: Blob) => ask<void>({ type: 'store', name, file }, new AbortController().signal, (message, resolve) => {
  if (message.type === 'done') resolve();
});

/** A korábbi, már nem kellő exportok törlése a böngésző tárhelyéről. */
export async function clearStoredExports() {
  try {
    const root = await neededFolder();
    const names: string[] = [];
    for await (const [name] of (root as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
      if (/\.(mp4|m4a)$/.test(name)) names.push(name);
    }
    await Promise.all(names.map((name) => root.removeEntry(name).catch(() => {})));
  } catch {
    // Privát ablakban nincs ilyen tárhely, ilyenkor nincs mit törölni.
  }
}
