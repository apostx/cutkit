import { CanvasSource, Mp4OutputFormat, Output, Quality, StreamTarget, getFirstEncodableVideoCodec, type StreamTargetChunk } from 'mediabunny';
import { probe } from '../media/probe';
import { newId } from '../model/timeline';
import type { Source } from '../model/types';
import { madeName } from '../project/store';

/** Egy álló képből rövid videó, hogy darabként az idősávra kerülhessen; a hosszát a kimerevítés adja. */
export async function stillVideo(picture: OffscreenCanvas, name: string): Promise<Source> {
  const { width, height } = picture;
  const quality = new Quality({ bitrate: Math.round(Math.max(4e6, width * height * 6)) });
  const codec = await getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width, height, quality });
  if (!codec) throw new Error('Ezt a felbontást ez az eszköz nem tudja kódolni.');
  const id = newId();
  const folder = await navigator.storage.getDirectory();
  const handle = await folder.getFileHandle(madeName(id), { create: true });
  const disk = await handle.createWritable();
  try {
    const target = new StreamTarget(new WritableStream<StreamTargetChunk>({ write: ({ data, position }) => disk.write({ type: 'write', data, position }) }));
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target });
    const source = new CanvasSource(picture, { codec, quality, keyFrameInterval: 0 });
    output.addVideoTrack(source, { frameRate: 30 });
    await output.start();
    for (let i = 0; i < 15; i++) await source.add(i / 30, 1 / 30);
    await output.finalize();
    await disk.close();
    return { ...(await probe(new File([await handle.getFile()], `${name}.mp4`, { type: 'video/mp4' }))), id, name, made: true };
  } catch (error) {
    await disk.abort().catch(() => {});
    await folder.removeEntry(madeName(id)).catch(() => {});
    throw error;
  }
}
