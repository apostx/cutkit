import { neededFolder } from '../project/disk';
import { BlobSource, ALL_FORMATS, Conversion, Input, Mp4OutputFormat, Output, StreamTarget, type StreamTargetChunk } from 'mediabunny';
import { probe } from '../media/probe';
import { newId } from '../model/timeline';
import type { Source } from '../model/types';
import { madeName } from '../project/store';

export interface RecordOptions {
  camera: boolean;
  microphone: boolean;
}

export interface Recorded {
  screen: Source;
  /** A kamera képe külön felvételként; `lag` másodperccel később indult, mint a képernyőé. */
  camera: { source: Source; lag: number } | null;
}

export interface Recording {
  /** A kamera élő képe, hogy lehessen igazítani. */
  view: MediaStream | null;
  /** Leállítja, és elkészíti a szerkeszthető fájlokat. */
  stop(onProgress: (ratio: number) => void): Promise<Recorded>;
  cancel(): void;
}

/** Az MP4 a legjobb: gyorsan menthető, és mindenhol megy. */
const TYPES = ['video/mp4;codecs=avc1.640033,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];

/** Érthető magyarázat a böngésző hibájára; null, ha a felhasználó egyszerűen meggondolta magát. */
export function recordError(error: unknown, step: 'screen' | 'camera'): string | null {
  const name = (error as DOMException).name;
  if (name === 'NotAllowedError' && step === 'screen') return null;
  if (name === 'NotAllowedError') return 'A böngésző nem kapott engedélyt a kamerához vagy a mikrofonhoz. A címsor melletti ikonnál engedélyezheted.';
  if (name === 'NotFoundError') return 'Nem találtam kamerát vagy mikrofont. Kapcsold ki, amelyik nincs.';
  if (name === 'NotReadableError') return 'A kamerát vagy a mikrofont épp egy másik program használja.';
  return `A felvétel nem indult el: ${(error as Error).message}`;
}

const folder = neededFolder;
const remove = async (name: string) => (await folder()).removeEntry(name).catch(() => {});

/** Egy adatfolyam rögzítése. Menet közben a lemezre ír, hogy a hosszú felvétel se fogyassza el a memóriát. */
async function tape(stream: MediaStream, bitrate: number) {
  const name = `felvetel-${newId()}.render`;
  const file = await (await folder()).getFileHandle(name, { create: true });
  const disk = await file.createWritable();
  const mimeType = TYPES.find((type) => MediaRecorder.isTypeSupported(type));
  const recorder = new MediaRecorder(stream, { ...(mimeType && { mimeType }), videoBitsPerSecond: bitrate, audioBitsPerSecond: 160_000 });
  let writing = Promise.resolve();
  let failed: unknown = null;
  recorder.ondataavailable = ({ data }) => {
    writing = writing.then(() => disk.write(data)).catch((error) => { failed ??= error; });
  };
  const started = new Promise<number>((resolve) => { recorder.onstart = () => resolve(performance.now()); });
  const stopped = new Promise<void>((resolve) => { recorder.onstop = () => resolve(); });
  return {
    start: () => recorder.start(1000),
    started,
    async finish(): Promise<File> {
      if (recorder.state !== 'inactive') recorder.stop();
      await stopped;
      await writing;
      await disk.close();
      if (failed) throw failed instanceof DOMException && failed.name === 'QuotaExceededError' ? new Error('A felvétel közben elfogyott a hely a lemezen.') : failed;
      return file.getFile();
    },
    async discard() {
      if (recorder.state !== 'inactive') recorder.stop();
      await writing;
      await disk.abort().catch(() => {});
      await remove(name);
    },
    remove: () => remove(name),
  };
}

/** A nyers felvételben nincs tartalomjegyzék, ezért nem lehet benne ugrálni. Átcsomagolja, a képhez és a hanghoz nem nyúl. */
async function repack(raw: File, title: string, onProgress: (ratio: number) => void): Promise<Source> {
  const id = newId();
  const handle = await (await folder()).getFileHandle(madeName(id), { create: true });
  const disk = await handle.createWritable();
  const input = new Input({ source: new BlobSource(raw), formats: ALL_FORMATS });
  try {
    const target = new StreamTarget(new WritableStream<StreamTargetChunk>({ write: ({ data, position }) => disk.write({ type: 'write', data, position }) }), { chunked: true });
    const conversion = await Conversion.init({ input, output: new Output({ format: new Mp4OutputFormat({ fastStart: false }), target }) });
    if (!conversion.isValid) throw new Error('A böngésző olyan felvételt készített, amit nem lehet feldolgozni.');
    conversion.onProgress = onProgress;
    await conversion.execute();
    await disk.close();
    return { ...(await probe(new File([await handle.getFile()], `${title}.mp4`, { type: 'video/mp4' }))), id, made: true };
  } catch (error) {
    await disk.abort().catch(() => {});
    await remove(madeName(id));
    throw error;
  } finally {
    input.dispose();
  }
}

const titled = (name: string) => `${name} ${new Date().toLocaleString('hu', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`.replace(/[:/\\]/g, '.');

export interface CameraRecording {
  view: MediaStream;
  /** Innentől rögzít; előtte csak a kép látszik, hogy be lehessen állni. */
  start(): void;
  stop(onProgress: (ratio: number) => void): Promise<Source>;
  cancel(): void;
}

/** Kamera és mikrofon egy fájlba, a súgógéphez. Telefonon is megy. */
export async function openCamera(facing: 'user' | 'environment'): Promise<CameraRecording> {
  let view: MediaStream;
  try {
    view = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
      audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true },
    });
  } catch (error) {
    throw new Error(recordError(error, 'camera')!);
  }
  const release = () => view.getTracks().forEach((track) => track.stop());
  const { width = 1920, height = 1080 } = view.getVideoTracks()[0].getSettings();
  try {
    const film = await tape(view, Math.min(16e6, Math.max(5e6, width * height * 5)));
    return {
      view,
      start: film.start,
      async stop(onProgress) {
        try {
          const raw = await film.finish();
          release();
          return await repack(raw, titled('Kamerafelvétel'), onProgress);
        } finally {
          release();
          await film.remove();
        }
      },
      cancel() {
        void film.discard();
        release();
      },
    };
  } catch (error) {
    release();
    throw error;
  }
}

/** A képernyő rögzítése, mellette külön fájlba a kamera. `onEnd`: a böngésző sávján állították le a megosztást. */
export async function startRecording(options: RecordOptions, onEnd: () => void): Promise<Recording> {
  const streams: MediaStream[] = [];
  let mixer: AudioContext | null = null;
  const release = () => {
    streams.forEach((stream) => stream.getTracks().forEach((track) => track.stop()));
    if (mixer?.state !== 'closed') void mixer?.close();
  };
  let step: 'screen' | 'camera' = 'screen';
  try {
    // A saját lapunkat ne kínálja fel: végtelen tükör lenne.
    const display = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true, selfBrowserSurface: 'exclude', surfaceSwitching: 'include' } as DisplayMediaStreamOptions);
    streams.push(display);
    step = 'camera';
    const own = options.camera || options.microphone ? await navigator.mediaDevices.getUserMedia({
      video: options.camera && { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
      audio: options.microphone && { echoCancellation: display.getAudioTracks().length > 0, noiseSuppression: true, autoGainControl: true },
    }) : null;
    if (own) streams.push(own);

    let sound = [...display.getAudioTracks(), ...(own?.getAudioTracks() ?? [])];
    if (sound.length > 1) {
      mixer = new AudioContext({ sampleRate: 48_000 });
      const out = mixer.createMediaStreamDestination();
      for (const track of sound) mixer.createMediaStreamSource(new MediaStream([track])).connect(out);
      sound = out.stream.getAudioTracks();
    }
    const [picture] = display.getVideoTracks();
    picture.contentHint = 'detail'; // a szöveg legyen éles
    const { width = 1920, height = 1080 } = picture.getSettings();
    const screen = await tape(new MediaStream([picture, ...sound]), Math.min(20e6, Math.max(5e6, width * height * 4)));
    const face = own && options.camera ? await tape(new MediaStream(own.getVideoTracks()), 4e6) : null;
    screen.start();
    face?.start();
    const starts = Promise.all([screen.started, face?.started ?? 0]);
    picture.addEventListener('ended', onEnd);
    return {
      view: face && own,
      async stop(onProgress) {
        picture.removeEventListener('ended', onEnd);
        try {
          const [files, [screenAt, faceAt]] = await Promise.all([Promise.all([screen.finish(), face?.finish() ?? null]), starts]);
          release();
          const source = await repack(files[0], titled('Képernyőfelvétel'), (ratio) => onProgress(face ? ratio * 0.7 : ratio));
          const camera = files[1] && { source: await repack(files[1], 'Kamera', (ratio) => onProgress(0.7 + ratio * 0.3)), lag: (faceAt - screenAt) / 1000 };
          return { screen: source, camera };
        } finally {
          release();
          await screen.remove();
          await face?.remove();
        }
      },
      cancel() {
        picture.removeEventListener('ended', onEnd);
        void screen.discard();
        void face?.discard();
        release();
      },
    };
  } catch (error) {
    release();
    const message = recordError(error, step);
    throw message === null ? new DOMException('', 'AbortError') : new Error(message);
  }
}
