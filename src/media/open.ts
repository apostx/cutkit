import {
  ADTS, BlobSource, CanvasSink, EncodedPacketSink, FLAC, Input, MATROSKA, MP3, MP4, OGG, QTFF, WAVE, WEBM,
  type InputAudioTrack, type InputVideoTrack,
} from 'mediabunny';

export interface OpenMedia {
  input: Input;
  video: InputVideoTrack;
  audio: InputAudioTrack | null;
  /** Külön mikrofon hangja: ennyivel tart később, mint a videó. */
  shift?: number;
}

/**
 * Megnyit egy videót. A BlobSource csak a szükséges bájtokat olvassa fel a lemezről,
 * ezért a fájl mérete (akár több tíz GB) nem számít a memóriának.
 */
export async function openMedia(file: Blob): Promise<OpenMedia> {
  const input = new Input({ source: new BlobSource(file), formats: [MP4, QTFF, WEBM, MATROSKA] });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video) throw new Error('Ebben a fájlban nincs videósáv.');
    const audio = await input.getPrimaryAudioTrack();
    return { input, video, audio: audio && (await isBroken(audio)) ? null : audio };
  } catch (error) {
    input.dispose();
    throw error;
  }
}

/** Sérült fájlban a hang akár évekkel későbbre is eshet; ennyi csendet végigolvasva a program sosem végezne. */
const LATEST = 48 * 3600;
const isBroken = async (audio: InputAudioTrack) => Math.abs(await audio.getFirstTimestamp()) > LATEST;

/** Egy felvétel azzal a hanggal, ami a kész videóban is szól majd. */
export interface SourceFile {
  file: File;
  dub?: { file: File; offset: number };
}

export async function openSource({ file, dub }: SourceFile): Promise<OpenMedia> {
  const media = await openMedia(file);
  return dub ? { ...media, audio: (await openSong(dub.file)).audio, shift: dub.offset } : media;
}

/** Megnyit egy hangfájlt háttérzenének; videó hangja is jó. */
export async function openSong(file: Blob): Promise<{ input: Input; audio: InputAudioTrack }> {
  const input = new Input({ source: new BlobSource(file), formats: [MP3, MP4, QTFF, WAVE, OGG, FLAC, ADTS, WEBM, MATROSKA] });
  try {
    const audio = await input.getPrimaryAudioTrack();
    if (!audio) throw new Error('Ebben a fájlban nincs hang.');
    if (await isBroken(audio)) throw new Error('Ennek a fájlnak sérült a hangsávja.');
    return { input, audio };
  } catch (error) {
    input.dispose();
    throw error;
  }
}

/** Kicsinyített képek és a kulcskockák helye, a filmszalaghoz. */
export const pictures = (video: InputVideoTrack, height: number) => ({ canvases: new CanvasSink(video, { height }), packets: new EncodedPacketSink(video) });

/** Teljes méretű képkockák sorban. */
export const fullFrames = (video: InputVideoTrack) => new CanvasSink(video, { poolSize: 2 });
