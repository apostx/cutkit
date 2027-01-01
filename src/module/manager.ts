import type { Store } from './store';

export type ModuleStatus =
  | { name: 'checking' | 'missing' | 'ready' }
  /** `left`: becsült hátralévő másodperc, ha már van miből becsülni. */
  | { name: 'downloading'; ratio: number; left: number | null }
  | { name: 'failed'; message: string };

/** Amit a munkaszál a letöltésről mond. */
type Message = { type: 'step'; ratio: number } | { type: 'downloaded' } | { type: 'error'; message: string } | { type: string };

/**
 * Egy nagy, külön letöltendő rész állapota. A letöltés az egész oldalhoz tartozik, nem egy ablakhoz: közben tovább lehet
 * dolgozni, és minden funkció ugyanazt látja. `start` egy munkaszálat ad, ami a `{ type: 'download' }` kérésre letölti.
 */
export function createManager(store: Pick<Store<string>, 'has' | 'remove'>, start: () => Worker, /** Ha egy munkaszál több modellt is ismer: melyikről van szó. */ which: object = {}) {
  let status: ModuleStatus = { name: 'checking' };
  let worker: Worker | null = null;
  const listeners = new Set<() => void>();
  const set = (next: ModuleStatus) => {
    status = next;
    listeners.forEach((listener) => listener());
  };
  const stop = () => {
    worker?.terminate();
    worker = null;
  };
  return {
    status: () => status,
    subscribe(listener: () => void) {
      if (listeners.size === 0 && status.name === 'checking') void store.has().then((ready) => { if (status.name === 'checking') set({ name: ready ? 'ready' : 'missing' }); });
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    download() {
      if (status.name === 'downloading' || status.name === 'ready') return;
      stop();
      set({ name: 'downloading', ratio: 0, left: null });
      const started = { at: performance.now(), ratio: -1 };
      worker = start();
      worker.onmessage = ({ data }: MessageEvent<Message>) => {
        if (data.type === 'step') {
          const { ratio } = data as { ratio: number };
          // Folytatásnál a már meglévő részt nem számoljuk bele a sebességbe.
          if (started.ratio < 0) Object.assign(started, { at: performance.now(), ratio });
          const seconds = (performance.now() - started.at) / 1000;
          const gained = ratio - started.ratio;
          set({ name: 'downloading', ratio, left: seconds > 3 && gained > 0.002 ? (seconds / gained) * (1 - ratio) : null });
        } else {
          stop();
          set(data.type === 'error' ? { name: 'failed', message: (data as { message: string }).message } : { name: 'ready' });
        }
      };
      worker.onerror = () => {
        stop();
        set({ name: 'failed', message: 'A letöltés váratlanul leállt. Indítsd újra: onnan folytatja, ahol tartott.' });
      };
      worker.postMessage({ type: 'download', ...which });
    },
    /** Megszakítás; a már letöltött rész megmarad. */
    cancel() {
      if (status.name !== 'downloading') return;
      stop();
      set({ name: 'missing' });
    },
    async remove() {
      stop();
      await store.remove();
      set({ name: 'missing' });
    },
  };
}
