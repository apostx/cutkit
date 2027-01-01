import { isPhone } from '../device';
import { MODEL_BYTES, hasModel, removeModel } from './model';
import type { SpeechMessage, SpeechRequest } from './worker';

export type SpeechStatus =
  | { name: 'checking' | 'missing' | 'ready' }
  /** `left`: becsült hátralévő másodperc, ha már van miből becsülni. */
  | { name: 'downloading'; ratio: number; left: number | null }
  | { name: 'failed'; message: string };

/**
 * A beszédfelismerő az egyetlen nagy, külön letöltendő része a programnak. A letöltés az egész oldalhoz tartozik, nem egy
 * ablakhoz: közben tovább lehet dolgozni, és minden funkció ugyanazt az állapotot látja.
 */
let status: SpeechStatus = { name: 'checking' };
let worker: Worker | null = null;
const listeners = new Set<() => void>();

const set = (next: SpeechStatus) => {
  status = next;
  listeners.forEach((listener) => listener());
};
const stop = () => {
  worker?.terminate();
  worker = null;
};

export const speechBytes = MODEL_BYTES;
/** Telefonon nem fér el a memóriában (kb. 2,5 GB). */
export const speechPossible = () => !isPhone() && typeof WebAssembly !== 'undefined' && !!navigator.storage?.getDirectory;
export const speechStatus = () => status;

export function subscribeSpeech(listener: () => void) {
  if (listeners.size === 0 && status.name === 'checking') void hasModel().then((ready) => { if (status.name === 'checking') set({ name: ready ? 'ready' : 'missing' }); });
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function downloadSpeech() {
  if (status.name === 'downloading' || status.name === 'ready') return;
  stop();
  set({ name: 'downloading', ratio: 0, left: null });
  const started = { at: performance.now(), ratio: -1 };
  worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }: MessageEvent<SpeechMessage>) => {
    if (data.type === 'step') {
      // Folytatásnál a már meglévő részt nem számoljuk bele a sebességbe.
      if (started.ratio < 0) Object.assign(started, { at: performance.now(), ratio: data.ratio });
      const seconds = (performance.now() - started.at) / 1000;
      const gained = data.ratio - started.ratio;
      set({ name: 'downloading', ratio: data.ratio, left: seconds > 3 && gained > 0.002 ? (seconds / gained) * (1 - data.ratio) : null });
    } else {
      stop();
      set(data.type === 'error' ? { name: 'failed', message: data.message } : { name: 'ready' });
    }
  };
  worker.onerror = () => {
    stop();
    set({ name: 'failed', message: 'A letöltés váratlanul leállt. Indítsd újra: onnan folytatja, ahol tartott.' });
  };
  worker.postMessage({ type: 'download' } satisfies SpeechRequest);
}

/** Megszakítás; a már letöltött rész megmarad. */
export function cancelSpeech() {
  if (status.name !== 'downloading') return;
  stop();
  set({ name: 'missing' });
}

export async function deleteSpeech() {
  stop();
  await removeModel();
  set({ name: 'missing' });
}
