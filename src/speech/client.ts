import type { PlacedSegment } from '../audio/pcm';
import type { Source } from '../model/types';
import type { Line } from './lines';
import type { CaptionJob, CaptionMessage, CaptionStep } from './worker';

/** Leírja, mi hangzik el a részletben. A hang nem hagyja el a gépet; megszakításkor a szál és a memóriája is felszabadul. */
export function writeCaptions(
  sound: PlacedSegment[], sources: Map<string, Source>, signal: AbortSignal, onStep: (step: CaptionStep, ratio: number) => void,
): Promise<Line[]> {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  return new Promise<Line[]>((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
    worker.onmessage = ({ data }: MessageEvent<CaptionMessage>) => {
      if (data.type === 'step') onStep(data.step, data.ratio);
      else if (data.type === 'done') resolve(data.lines);
      else reject(new Error(data.message));
    };
    worker.onerror = (event) => reject(new Error(event.message || 'A beszédfelismerés váratlanul leállt. Lehet, hogy kevés a memória: zárj be más lapokat, és próbáld újra.'));
    const files = [...new Set(sound.map((s) => s.sourceId))].map((id) => ({ id, file: sources.get(id)!.file }));
    worker.postMessage({ sound, files } satisfies CaptionJob);
  }).finally(() => worker.terminate());
}
