import type { Source } from '../model/types';

/** Ennyi kitérést mérünk másodpercenként. */
export const PEAKS = 100;
/** Ekkora részeket mérünk egyszerre, másodperc. */
const CHUNK = 30;

export interface WaveRequest {
  key: string;
  file: File;
  /** Ennyivel tart később a külön mikrofon hangja. */
  shift: number;
  from: number;
  to: number;
}
export interface WaveAnswer {
  peaks: Uint8Array<ArrayBuffer> | null;
}

interface Wanted extends WaveRequest {
  listeners: Set<() => void>;
}

/** A hullámforma csúcsai. Csak a látható részt méri meg, darabonként, a háttérben; ami kész, az megmarad. */
export class WaveStore {
  private readonly done = new Map<string, Uint8Array | null>();
  private readonly queue = new Map<string, Wanted>();
  /** Felvételenként a hangos részek szintje: ehhez mérve rajzolunk, hogy a halkan felvett beszéd is látsszon. */
  private readonly tops = new Map<string, number>();
  private readonly shown = new Map<string, Set<() => void>>();
  private worker: Worker | null = null;
  private busy = false;

  private static key = ({ id, dub }: Source) => `${id} ${dub?.url ?? ''} ${dub?.offset ?? ''}`;

  /** Kéri a [from, to) rész csúcsait; a `listener` minden elkészült darabnál szól. A visszaadott függvény lemondja. */
  request(source: Source, from: number, to: number, listener: () => void): () => void {
    if (!source.hasAudio || typeof AudioDecoder === 'undefined') return () => {};
    const asked: [string, Wanted][] = [];
    for (let n = Math.floor(Math.max(0, from) / CHUNK); n * CHUNK < Math.min(to, source.duration); n++) {
      const key = WaveStore.key(source);
      const id = `${key}@${n}`;
      if (this.done.has(id)) continue;
      let wanted = this.queue.get(id);
      if (!wanted) {
        wanted = { key, file: source.dub?.file ?? source.file, shift: source.dub?.offset ?? 0, from: n * CHUNK, to: (n + 1) * CHUNK, listeners: new Set() };
        this.queue.set(id, wanted);
      }
      wanted.listeners.add(listener);
      asked.push([id, wanted]);
    }
    const all = this.shown.get(WaveStore.key(source)) ?? new Set();
    this.shown.set(WaveStore.key(source), all.add(listener));
    void this.work();
    return () => {
      all.delete(listener);
      for (const [id, wanted] of asked) {
        wanted.listeners.delete(listener);
        if (wanted.listeners.size === 0) this.queue.delete(id);
      }
    };
  }

  /** Megvárja, amíg a [from, to) rész minden csúcsa megvan. */
  async ready(source: Source, from: number, to: number): Promise<void> {
    if (!source.hasAudio || typeof AudioDecoder === 'undefined') return;
    const missing = () => {
      for (let n = Math.floor(Math.max(0, from) / CHUNK); n * CHUNK < Math.min(to, source.duration); n++) if (!this.done.has(`${WaveStore.key(source)}@${n}`)) return true;
      return false;
    };
    while (missing()) {
      let cancel = () => {};
      await new Promise<void>((resolve) => { cancel = this.request(source, from, to, resolve); });
      cancel();
    }
  }

  /** Milyen magas a hullám a [from, to) részben, a felvétel hangos részeihez mérve; null, ha még nincs megmérve. */
  height(source: Source, from: number, to: number): number | null {
    const key = WaveStore.key(source);
    const last = Math.max(Math.floor(from * PEAKS) + 1, Math.ceil(to * PEAKS));
    let best = -1;
    for (let i = Math.max(0, Math.floor(from * PEAKS)); i < last;) {
      const n = Math.floor(i / (CHUNK * PEAKS));
      const end = Math.min(last, (n + 1) * CHUNK * PEAKS);
      const peaks = this.done.get(`${key}@${n}`);
      if (peaks) for (; i < end; i++) best = Math.max(best, peaks[i - n * CHUNK * PEAKS]);
      i = end;
    }
    return best < 0 ? null : best / 255 / (this.tops.get(key) ?? 1);
  }

  private async work() {
    if (this.busy) return;
    this.busy = true;
    this.worker ??= new Worker(new URL('./waveWorker.ts', import.meta.url), { type: 'module' });
    while (this.queue.size > 0) {
      const [id, wanted] = this.queue.entries().next().value!;
      const { listeners: _, ...request } = wanted;
      const peaks = await new Promise<Uint8Array | null>((resolve) => {
        this.worker!.onmessage = ({ data }: MessageEvent<WaveAnswer>) => resolve(data.peaks);
        this.worker!.onerror = () => resolve(null);
        this.worker!.postMessage(request);
      });
      this.done.set(id, peaks);
      this.queue.delete(id);
      const [before, top] = [this.tops.get(wanted.key), Math.max(this.tops.get(wanted.key) ?? QUIET, peaks ? loudPart(peaks) : 0)];
      this.tops.set(wanted.key, top);
      // Ha kiderül, hogy a felvétel máshol sokkal hangosabb, a már kirajzoltakat is ahhoz kell mérni.
      const affected = before === undefined || top > before * 1.1 ? this.shown.get(wanted.key) ?? wanted.listeners : wanted.listeners;
      affected.forEach((listener) => listener());
    }
    this.busy = false;
  }

  close() {
    this.worker?.terminate();
    this.worker = null;
  }
}

/** Ennél halkabb felvételt nem nagyítunk fel jobban, különben a csend zaja is hullámnak látszana. */
const QUIET = 0.04;

/** A csúcsok közül az, aminél csak a legmagasabb pár százalék nagyobb; egyetlen koccanás így nem nyomja össze a többit. */
export function loudPart(peaks: Uint8Array): number {
  const counts = new Uint32Array(256);
  for (const p of peaks) counts[p]++;
  let left = peaks.length * 0.03;
  for (let level = 255; level > 0; level--) if ((left -= counts[level]) < 0) return level / 255;
  return 0;
}
