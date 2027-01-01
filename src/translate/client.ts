import { createManager } from '../module/manager';
import { translatorStores, type Pair } from './model';
import type { TranslateMessage, TranslateRequest } from './worker';

const start = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
const manager = (pair: Pair) => ({ ...createManager(translatorStores[pair], start, { pair }), bytes: translatorStores[pair].bytes });
export const translators = { 'hu-en': manager('hu-en'), 'en-de': manager('en-de') };

/** Mondatok a másik nyelven, a gépen futó fordítóval. */
export function translate(pair: Pair, sentences: string[], signal: AbortSignal, onProgress: (done: number) => void): Promise<string[]> {
  const worker = start();
  const out: string[] = [];
  return new Promise<string[]>((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
    worker.onmessage = ({ data }: MessageEvent<TranslateMessage>) => {
      if (data.type === 'sentence') {
        out[data.index] = data.text;
        onProgress(data.index + 1);
      } else if (data.type === 'done') resolve(out);
      else if (data.type === 'error') reject(new Error(data.message));
    };
    worker.onerror = () => reject(new Error('A fordítás váratlanul leállt. Lehet, hogy kevés a memória: zárj be más lapokat, és próbáld újra.'));
    worker.postMessage({ type: 'translate', pair, sentences } satisfies TranslateRequest);
  }).finally(() => worker.terminate());
}
