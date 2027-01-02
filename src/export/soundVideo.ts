import {
  AudioSample, AudioSampleSource, BufferSource, BufferTarget, CanvasSource, EncodedAudioPacketSource, EncodedPacketSink, EncodedVideoPacketSource, Input, MP4, Mp4OutputFormat, Output, Quality, StreamTarget,
  getFirstEncodableVideoCodec, type EncodedPacket, type StreamTargetChunk,
} from 'mediabunny';
import { placeSound, type Pcm } from '../audio/pcm';
import { renderPcm } from '../audio/render';
import { openSong } from '../media/open';
import { probe } from '../media/probe';
import { newId } from '../model/timeline';
import type { Source } from '../model/types';
import { madeName } from '../project/store';
import { prepareAac } from './audio';

const RATE = 30;
/** Ennyi másodpercenként van kulcskocka: így egy órás podcast képe sem foglal sokat, de a videóban lehet ugrálni. */
const GROUP = 5;

/** Két egymás utáni képcsoport; ezekből ismételve áll össze az álló kép, akármilyen hosszú a hang. */
async function pictureGroups(picture: OffscreenCanvas): Promise<{ codec: 'avc' | 'hevc' | 'vp9' | 'av1'; config: VideoDecoderConfig; packets: EncodedPacket[] }> {
  const { width, height } = picture;
  const quality = new Quality({ bitrate: Math.round(Math.max(1.5e6, width * height * 2)) });
  const codec = await getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width, height, quality }) as 'avc' | 'hevc' | 'vp9' | 'av1' | null;
  if (!codec) throw new Error('Ez a böngésző nem tud videót kódolni.');
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat(), target });
  const source = new CanvasSource(picture, { codec, quality, keyFrameInterval: GROUP });
  output.addVideoTrack(source, { frameRate: RATE });
  await output.start();
  for (let i = 0; i < 2 * GROUP * RATE; i++) await source.add(i / RATE, 1 / RATE);
  await output.finalize();
  const input = new Input({ source: new BufferSource(target.buffer!), formats: [MP4] });
  const track = (await input.getPrimaryVideoTrack())!;
  const packets: EncodedPacket[] = [];
  for await (const packet of new EncodedPacketSink(track).packets()) packets.push(packet);
  const config = (await track.getDecoderConfig())!;
  input.dispose();
  return { codec, config, packets };
}

/** Másodpercnyi darabokba gyűjtve. Az MP3 kockái 26 ezredmásodpercesek: egyenként adva a kódoló többet várna, mint dolgozna. */
async function* seconds(blocks: AsyncIterable<Pcm>, rate: number): AsyncGenerator<{ data: Float32Array<ArrayBuffer>; start: number }, void, void> {
  let waiting: Pcm[] = [];
  let [count, start] = [0, 0];
  const pack = () => {
    const data = new Float32Array(2 * count);
    let at = 0;
    for (const [left, right] of waiting) {
      data.set(left, at);
      data.set(right, count + at);
      at += left.length;
    }
    const packed = { data, start };
    start += count;
    [waiting, count] = [[], 0];
    return packed;
  };
  for await (const block of blocks) {
    waiting.push(block);
    count += block[0].length;
    if (count >= rate) yield pack();
  }
  if (count > 0) yield pack();
}

/** Hangfelvételből videó, egy álló képpel. A hang, ha lehet, változatlanul kerül bele. */
export async function soundVideo(file: File, picture: OffscreenCanvas, { onProgress, signal }: { onProgress?: (ratio: number) => void; signal?: AbortSignal } = {}): Promise<Source> {
  const name = file.name.replace(/\.[^.]+$/, '');
  const { input, audio } = await openSong(file);
  const id = newId();
  const folder = await navigator.storage.getDirectory();
  const handle = await folder.getFileHandle(madeName(id), { create: true });
  const disk = await handle.createWritable();
  try {
    const duration = await audio.computeDuration();
    if (!(duration > 0)) throw new Error('A hang hossza nem olvasható ki.');
    const { codec, config, packets } = await pictureGroups(picture);
    signal?.throwIfAborted();
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target: new StreamTarget(new WritableStream<StreamTargetChunk>({ write: ({ data, position }) => disk.write({ type: 'write', data, position }) }), { chunked: true }) });
    const video = new EncodedVideoPacketSource(codec);
    output.addVideoTrack(video, { frameRate: RATE });

    const copied = (await audio.getCodec()) === 'aac';
    if (!copied && !(await audio.canDecode())) throw new Error('Ezt a hangot ez a böngésző nem tudja kicsomagolni. MP3, M4A vagy WAV biztosan jó.');
    if (!copied) await prepareAac(await audio.getSampleRate());
    const sound = copied ? new EncodedAudioPacketSource('aac') : new AudioSampleSource({ codec: 'aac', quality: new Quality({ bitrate: 160_000 }) });
    output.addAudioTrack(sound);
    await output.start();

    const frames = Math.ceil(duration * RATE);
    let frame = 0;
    /** A kép sosem jár sokkal a hang előtt vagy mögött, így a fájl írás közben sem nő a memóriában. */
    const drawUntil = async (time: number) => {
      for (; frame < frames && frame / RATE <= time; frame++) {
        const packet = packets[frame % packets.length];
        await video.add(packet.clone({ timestamp: frame / RATE, duration: 1 / RATE, sequenceNumber: frame }), frame === 0 ? { decoderConfig: config } : undefined);
      }
      onProgress?.(Math.min(1, time / duration));
      signal?.throwIfAborted();
    };
    let last = -1;
    const keepUp = async (time: number) => {
      if (time - last < 0.5) return;
      last = time;
      await drawUntil(time);
    };
    if (sound instanceof EncodedAudioPacketSource) {
      const decoderConfig = (await audio.getDecoderConfig())!;
      let first = true;
      for await (const packet of new EncodedPacketSink(audio).packets()) {
        if (packet.timestamp < 0) continue;
        await keepUp(packet.timestamp);
        await sound.add(packet, first ? { decoderConfig } : undefined);
        first = false;
      }
    } else {
      const rate = await audio.getSampleRate();
      for await (const { data, start } of seconds(renderPcm(placeSound([{ sourceId: 'hang', in: 0, out: duration, muted: false }]), new Map([['hang', { audio }]]), rate), rate)) {
        const sample = new AudioSample({ data, format: 'f32-planar', numberOfChannels: 2, sampleRate: rate, timestamp: start / rate });
        await keepUp(sample.timestamp);
        await sound.add(sample);
        sample.close();
      }
    }
    await drawUntil(duration);
    await output.finalize();
    await disk.close();
    return { ...(await probe(new File([await handle.getFile()], `${name}.mp4`, { type: 'video/mp4' }))), id, name, made: true };
  } catch (error) {
    await disk.abort().catch(() => {});
    await folder.removeEntry(madeName(id)).catch(() => {});
    throw error;
  } finally {
    input.dispose();
  }
}
