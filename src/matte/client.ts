import { isPhone } from '../device';
import type { PackedMatte } from './pack';
import type { MatteMessage, MatteRequest } from './worker';

const start = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
const ask = (worker: Worker, request: MatteRequest, transfer: Transferable[] = []) => worker.postMessage(request, transfer);

/** Egyetlen kocka maszkja az előnézethez. */
export async function matteFrame(picture: OffscreenCanvas): Promise<{ alpha: Uint8Array; width: number; height: number }> {
  const worker = start();
  try {
    const bitmap = await createImageBitmap(picture);
    return await new Promise((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<MatteMessage>) => {
        if (data.type === 'frame') resolve(data);
        else if (data.type === 'error') reject(new Error(data.message));
      };
      worker.onerror = () => reject(new Error('A háttér felismerése váratlanul leállt.'));
      ask(worker, { type: 'frame', picture: bitmap }, [bitmap]);
    });
  } finally {
    worker.terminate();
  }
}

/** Ekkora részeket kap egy szál, másodperc. */
const CHUNK = 5;

/** Egy felvétel [from, to) részének maszkjai, időrendben, több szálon. */
export async function matteRange(file: File, from: number, to: number, signal: AbortSignal, onProgress: (ratio: number) => void): Promise<PackedMatte[]> {
  const count = Math.max(1, Math.ceil((to - from) / CHUNK));
  const tasks = Array.from({ length: count }, (_, i) => ({ from: from + ((to - from) * i) / count, to: from + ((to - from) * (i + 1)) / count }));
  const workers = Array.from({ length: Math.min(count, isPhone() ? 1 : Math.max(1, Math.min(6, navigator.hardwareConcurrency - 1))) }, start);
  const parts: PackedMatte[][] = [];
  let next = 0;
  let done = 0;
  try {
    await Promise.all(workers.map((worker) => new Promise<void>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason));
      let index = -1;
      const feed = () => {
        index = next++;
        if (!tasks[index]) return resolve();
        ask(worker, { type: 'range', file, ...tasks[index] });
      };
      worker.onmessage = ({ data }: MessageEvent<MatteMessage>) => {
        if (data.type === 'error') reject(new Error(data.message));
        else if (data.type === 'step') onProgress(Math.min(1, (done += data.seconds) / (to - from)));
        else if (data.type === 'range') {
          parts[index] = data.mattes;
          feed();
        }
      };
      worker.onerror = () => reject(new Error('A háttér felismerése váratlanul leállt. Lehet, hogy kevés a memória.'));
      feed();
    })));
  } finally {
    workers.forEach((worker) => worker.terminate());
  }
  return parts.flat();
}
