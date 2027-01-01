import type { PlacedSegment } from '../audio/pcm';
import type { Range } from '../audio/silence';
import { filesOf } from '../export/client';
import type { Source } from '../model/types';
import type { Word } from './recognizer';
import type { SpeechMessage, SpeechRequest } from './worker';

export interface Transcript {
  words: Word[];
  silences: Range[];
  /** A részlet hossza. */
  total: number;
}

/**
 * Leírja, mi hangzik el a részletben, a már letöltött felismerővel. A hang nem hagyja el a gépet;
 * megszakításkor és a végén a szál, vele a memória is felszabadul.
 */
export function transcribe(sound: PlacedSegment[], sources: Map<string, Source>, signal: AbortSignal, onProgress: (ratio: number) => void): Promise<Transcript> {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  return new Promise<Transcript>((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
    worker.onmessage = ({ data }: MessageEvent<SpeechMessage>) => {
      if (data.type === 'step') onProgress(data.ratio);
      else if (data.type === 'words') resolve(data);
      else if (data.type === 'error') reject(new Error(data.message));
    };
    worker.onerror = (event) => reject(new Error(event.message || 'A beszédfelismerés váratlanul leállt. Lehet, hogy kevés a memória: zárj be más lapokat, és próbáld újra.'));
    worker.postMessage({ type: 'transcribe', sound, files: filesOf(sound, sources) } satisfies SpeechRequest);
  }).finally(() => worker.terminate());
}
