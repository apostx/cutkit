import { AudioSampleSink, type InputAudioTrack } from 'mediabunny';
import { openSong } from './open';
import { PEAKS, type WaveAnswer, type WaveRequest } from './waves';

const opened = new Map<string, Promise<InputAudioTrack | null>>();
const open = (key: string, file: File) => {
  let track = opened.get(key);
  if (!track) {
    track = openSong(file).then(async ({ audio }) => ((await audio.canDecode()) ? audio : null), () => null);
    opened.set(key, track);
  }
  return track;
};

/** A hang legnagyobb kitérése század másodpercenként, 0–255 között. */
async function measure({ key, file, shift, from, to }: WaveRequest): Promise<Uint8Array<ArrayBuffer> | null> {
  const track = await open(key, file);
  if (!track) return null;
  const out = new Uint8Array(Math.round((to - from) * PEAKS));
  let plane = new Float32Array(0);
  for await (const sample of new AudioSampleSink(track).samples(from + shift, to + shift)) {
    const { numberOfFrames: count, sampleRate, numberOfChannels, timestamp } = sample;
    if (plane.length !== count) plane = new Float32Array(count);
    const start = timestamp - shift - from;
    for (let planeIndex = 0; planeIndex < Math.min(2, numberOfChannels); planeIndex++) {
      sample.copyTo(plane, { planeIndex, format: 'f32-planar' });
      for (let i = 0; i < count; i++) {
        const cell = Math.floor((start + i / sampleRate) * PEAKS);
        if (cell < 0 || cell >= out.length) continue;
        const level = Math.min(255, Math.round(Math.abs(plane[i]) * 255));
        if (level > out[cell]) out[cell] = level;
      }
    }
    sample.close();
  }
  return out;
}

self.onmessage = async ({ data }: MessageEvent<WaveRequest>) => {
  const peaks = await measure(data).catch(() => null);
  self.postMessage({ peaks } satisfies WaveAnswer, peaks ? { transfer: [peaks.buffer] } : undefined);
};
