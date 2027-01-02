import { CanvasSource, Mp4OutputFormat, Output, Quality, StreamTarget, getFirstEncodableVideoCodec, type StreamTargetChunk } from 'mediabunny';
import { probe } from '../media/probe';
import { newId } from '../model/timeline';
import type { Source } from '../model/types';
import { madeName } from '../project/store';

const RATE = 30;

interface Painting {
  name: string;
  width: number;
  height: number;
  frames: number;
  /** Megrajzolja a kockát; álló képnél nincs rá szükség. */
  paint?: (time: number) => void;
  onProgress?: (ratio: number) => void;
  signal?: AbortSignal;
}

/** Vászonra rajzolt kockákból rövid videó a böngésző tárában, hogy felvételként az idősávra vagy a kép fölé kerülhessen. */
export async function paintedVideo(canvas: OffscreenCanvas, { name, width, height, frames, paint, onProgress, signal }: Painting): Promise<Source> {
  const quality = new Quality({ bitrate: Math.round(Math.max(4e6, width * height * 6)) });
  const codec = await getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width, height, quality });
  if (!codec) throw new Error('Ezt a felbontást ez az eszköz nem tudja kódolni.');
  const id = newId();
  const folder = await navigator.storage.getDirectory();
  const handle = await folder.getFileHandle(madeName(id), { create: true });
  const disk = await handle.createWritable();
  try {
    const target = new StreamTarget(new WritableStream<StreamTargetChunk>({ write: ({ data, position }) => disk.write({ type: 'write', data, position }) }), { chunked: true });
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target });
    const source = new CanvasSource(canvas, { codec, quality, keyFrameInterval: paint ? 1 : 0 });
    output.addVideoTrack(source, { frameRate: RATE });
    await output.start();
    for (let i = 0; i < frames; i++) {
      signal?.throwIfAborted();
      paint?.(i / RATE);
      await source.add(i / RATE, 1 / RATE);
      onProgress?.((i + 1) / frames);
    }
    await output.finalize();
    await disk.close();
    return { ...(await probe(new File([await handle.getFile()], `${name}.mp4`, { type: 'video/mp4' }))), id, name, made: true };
  } catch (error) {
    await disk.abort().catch(() => {});
    await folder.removeEntry(madeName(id)).catch(() => {});
    throw error;
  }
}

/** Egy álló képből rövid videó, hogy darabként az idősávra kerülhessen; a hosszát a kimerevítés adja. */
export const stillVideo = (picture: OffscreenCanvas, name: string): Promise<Source> => paintedVideo(picture, { name, width: picture.width, height: picture.height, frames: 15 });
