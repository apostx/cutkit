import * as ort from 'onnxruntime-web/wasm';
import { translatorStores, type Pair } from './model';
import { Translator } from './translator';

export type TranslateRequest = { type: 'download'; pair: Pair } | { type: 'translate'; pair: Pair; sentences: string[] };
export type TranslateMessage =
  | { type: 'step'; ratio: number }
  | { type: 'downloaded' }
  /** Egy mondat kész. */
  | { type: 'sentence'; index: number; text: string }
  | { type: 'done' }
  | { type: 'error'; message: string };

const send = (message: TranslateMessage) => self.postMessage(message);
let last = 0;
const progress = (ratio: number) => {
  const now = performance.now();
  if (now - last < 100 && ratio < 1) return;
  last = now;
  send({ type: 'step', ratio });
};

self.onmessage = async ({ data }: MessageEvent<TranslateRequest>) => {
  try {
    const files = await translatorStores[data.pair].load(data.type === 'download' ? progress : () => {}, new AbortController().signal);
    if (data.type === 'download') return send({ type: 'downloaded' });
    ort.env.wasm.numThreads = 1;
    const translator = await Translator.load(ort, files);
    for (const [index, sentence] of data.sentences.entries()) send({ type: 'sentence', index, text: await translator.translate(sentence) });
    send({ type: 'done' });
  } catch (error) {
    const full = error instanceof DOMException && error.name === 'QuotaExceededError';
    send({ type: 'error', message: full ? 'Nincs elég hely a fordítónak: kb. 120 MB kell hozzá. Szabadíts fel tárhelyet, és próbáld újra.' : error instanceof Error ? error.message : String(error) });
  }
};
