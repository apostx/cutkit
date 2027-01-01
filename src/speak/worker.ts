import * as ort from 'onnxruntime-web/wasm';
import dictionary from './data/angol.dic?url';
import { speakerStore, type VoiceId } from './model';
import { Pronouncer } from './phonemes';
import { speedFor, trimQuiet } from './plan';
import { Speaker, VOICE_RATE } from './speaker';

export type SpeakRequest = { type: 'download' } | { type: 'say'; index: number; text: string; room: number; voice: VoiceId };
export type SpeakMessage =
  | { type: 'step'; ratio: number }
  | { type: 'downloaded' }
  | { type: 'said'; index: number; sound: Float32Array<ArrayBuffer> }
  | { type: 'error'; message: string };

const send = (message: SpeakMessage, transfer: Transferable[] = []) => self.postMessage(message, { transfer });
let last = 0;
const progress = (ratio: number) => {
  const now = performance.now();
  if (now - last < 100 && ratio < 1) return;
  last = now;
  send({ type: 'step', ratio });
};

const load = async () => {
  ort.env.wasm.numThreads = 1;
  const [files, response] = await Promise.all([speakerStore.load(() => {}, new AbortController().signal), fetch(dictionary)]);
  if (!response.ok || !response.body) throw new Error('A kiejtési szótár nem töltődött le. Ellenőrizd a netet, és próbáld újra.');
  const words = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).text();
  const floats = (bytes: Uint8Array) => new Float32Array(bytes.slice().buffer);
  return {
    pronouncer: new Pronouncer(words), voices: { woman: floats(files.woman), man: floats(files.man) },
    speaker: await Speaker.load(ort, files.model, new TextDecoder().decode(files.vocabulary)),
  };
};
let ready: ReturnType<typeof load> | null = null;

self.onmessage = async ({ data }: MessageEvent<SpeakRequest>) => {
  try {
    if (data.type === 'download') {
      await speakerStore.load(progress, new AbortController().signal);
      return send({ type: 'downloaded' });
    }
    const { pronouncer, speaker, voices } = await (ready ??= load());
    const phonemes = pronouncer.read(data.text);
    const sound = trimQuiet(await speaker.say(phonemes, voices[data.voice], speedFor(phonemes, data.room)), VOICE_RATE) as Float32Array<ArrayBuffer>;
    send({ type: 'said', index: data.index, sound }, [sound.buffer]);
  } catch (error) {
    const full = error instanceof DOMException && error.name === 'QuotaExceededError';
    send({ type: 'error', message: full ? 'Nincs elég hely a felolvasónak: kb. 95 MB kell hozzá. Szabadíts fel tárhelyet, és próbáld újra.' : error instanceof Error ? error.message : String(error) });
  }
};
