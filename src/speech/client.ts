import type { PlacedSegment } from '../audio/pcm';
import { filesOf } from '../export/client';
import type { Source } from '../model/types';
import type { SpeechMessage, SpeechPart, SpeechRequest } from './worker';

/**
 * Leírja, mi hangzik el, a már letöltött felismerővel; a kész részleteket sorban adja át. A hang nem hagyja el a gépet;
 * megszakításkor és a végén a szál, vele a memória is felszabadul.
 */
export function transcribe(sound: PlacedSegment[], sources: Map<string, Source>, signal: AbortSignal, onPart: (part: SpeechPart) => void): Promise<void> {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  return new Promise<void>((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
    worker.onmessage = ({ data }: MessageEvent<SpeechMessage>) => {
      if (signal.aborted) return;
      if (data.type === 'part') onPart(data);
      else if (data.type === 'done') resolve();
      else if (data.type === 'error') reject(new Error(data.message));
    };
    worker.onerror = (event) => reject(new Error(event.message || 'A beszédfelismerés váratlanul leállt. Lehet, hogy kevés a memória: zárj be más lapokat, és próbáld újra.'));
    worker.postMessage({ type: 'transcribe', sound, files: filesOf(sound, sources) } satisfies SpeechRequest);
  }).finally(() => worker.terminate());
}
