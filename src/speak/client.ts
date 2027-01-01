import { isPhone } from '../device';
import { createManager } from '../module/manager';
import { speakerStore, type VoiceId } from './model';
import { layOut, levelGain, toTrack, type Spoken } from './plan';
import { VOICE_RATE } from './speaker';
import type { SpeakMessage, SpeakRequest } from './worker';

const start = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
export const speaker = createManager(speakerStore, start);
export const speakerBytes = speakerStore.bytes;

/** A mondatok felolvasva, a helyükre téve, egyetlen hangfájlban, ami olyan hosszú, mint a videó. */
export async function speak(sentences: readonly Spoken[], voice: VoiceId, total: number, signal: AbortSignal, onProgress: (done: number) => void): Promise<File> {
  // Egy szál kb. annyi idő alatt végez, ameddig a beszéd tart; kettő még elfér a memóriában.
  const workers = Array.from({ length: Math.min(sentences.length, isPhone() || navigator.hardwareConcurrency < 4 ? 1 : 2) }, start);
  const sounds: Float32Array[] = [];
  let next = 0;
  let done = 0;
  try {
    await Promise.all(workers.map((worker) => new Promise<void>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason));
      const feed = () => {
        const index = next++;
        if (!sentences[index]) return resolve();
        worker.postMessage({ type: 'say', index, text: sentences[index].text, room: sentences[index].room, voice } satisfies SpeakRequest);
      };
      worker.onmessage = ({ data }: MessageEvent<SpeakMessage>) => {
        if (data.type === 'error') reject(new Error(data.message));
        else if (data.type === 'said') {
          sounds[data.index] = data.sound;
          onProgress(++done);
          feed();
        }
      };
      worker.onerror = () => reject(new Error('A felolvasás váratlanul leállt. Lehet, hogy kevés a memória: zárj be más lapokat, és próbáld újra.'));
      feed();
    })));
  } finally {
    workers.forEach((worker) => worker.terminate());
  }
  const places = layOut(sentences.map(({ from }, i) => ({ from, length: sounds[i].length / VOICE_RATE })));
  const gain = levelGain(sounds);
  return toTrack(sounds.map((sound, i) => ({ at: places[i], sound: sound.map((v) => v * gain) })), total, VOICE_RATE);
}
