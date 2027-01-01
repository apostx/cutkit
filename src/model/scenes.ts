import { clipLength, clipStart, speedOf } from './timeline';
import type { Clip } from './types';

/** Hol kerüljön új vágás az idősávra, hogy egyik darab se legyen `shortest`-nél rövidebb. */
export function sceneTimes(cuts: readonly { sourceId: string; time: number }[], clips: readonly Clip[], shortest: number): number[] {
  const out: number[] = [];
  clips.forEach((clip, i) => {
    if (clip.fixed || clip.freeze) return;
    const start = clipStart(clips, i);
    const end = start + clipLength(clip);
    let last = start;
    for (const time of cuts.filter((c) => c.sourceId === clip.sourceId && c.time > clip.in && c.time < clip.out).map((c) => c.time).sort((a, b) => a - b)) {
      const at = start + (time - clip.in) / speedOf(clip);
      if (at - last >= shortest && end - at >= shortest) {
        out.push(at);
        last = at;
      }
    }
  });
  return out;
}
