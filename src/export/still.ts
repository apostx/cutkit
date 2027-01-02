import { Mp4OutputFormat, Output, Quality, StreamTarget, VideoSampleSource, getFirstEncodableVideoCodec, type StreamTargetChunk } from 'mediabunny';
import { probe } from '../media/probe';
import { newId } from '../model/timeline';
import type { Source } from '../model/types';
import { frameOf, ownColors } from './colors';
import { madeSink } from './sink';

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
  const sink = await madeSink(id);
  try {
    const target = new StreamTarget(new WritableStream<StreamTargetChunk>({ write: (chunk) => sink.write(chunk) }), { chunked: true });
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target });
    const source = new VideoSampleSource({ codec, quality, keyFrameInterval: paint ? 1 : 0 });
    output.addVideoTrack(source, { frameRate: RATE });
    await output.start();
    const own = await ownColors();
    for (let i = 0; i < frames; i++) {
      signal?.throwIfAborted();
      paint?.(i / RATE);
      const frame = frameOf(own, canvas, { timestamp: i / RATE, duration: 1 / RATE });
      await source.add(frame);
      frame.close();
      onProgress?.((i + 1) / frames);
    }
    await output.finalize();
    return { ...(await probe(new File([await sink.finish()], `${name}.mp4`, { type: 'video/mp4' }))), id, name, made: true };
  } catch (error) {
    await sink.discard();
    throw error;
  }
}

/** Egy álló képből rövid videó, hogy darabként az idősávra kerülhessen; a hosszát a kimerevítés adja. */
export const stillVideo = (picture: OffscreenCanvas, name: string): Promise<Source> => paintedVideo(picture, { name, width: picture.width, height: picture.height, frames: 15 });
