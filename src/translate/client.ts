import { createManager } from '../module/manager';
import { translatorStore } from './model';
import type { TranslateMessage, TranslateRequest } from './worker';

const start = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
export const translator = createManager(translatorStore, start);
export const translatorBytes = translatorStore.bytes;

/** Mondatok angolul, a gépen futó fordítóval. */
export function translate(sentences: string[], signal: AbortSignal, onProgress: (done: number) => void): Promise<string[]> {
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
    worker.postMessage({ type: 'translate', sentences } satisfies TranslateRequest);
  }).finally(() => worker.terminate());
}
