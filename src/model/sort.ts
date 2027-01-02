import type { Range } from '../audio/silence';
import { clipLength, speedOf } from './timeline';
import type { Clip } from './types';

/** Válogatás közben lerakott jel: innentől kell vagy nem kell, a következő jelig. */
export interface Mark {
  time: number;
  keep: boolean;
}

/** Ennyi idő, mire az ember észreveszi, hogy váltott a kép, és megnyomja a gombot. */
export const REACTION = 0.5;

export const keptAt = (marks: readonly Mark[], time: number) => marks.reduce((keep, mark) => (mark.time <= time + 1e-6 ? mark.keep : keep), true);

/** Új jel a mostani pillanatban. Lejátszás közben a reakcióidővel előbbre kerül; amit közben átlépett, azt felülírja. */
export function addMark(marks: readonly Mark[], now: number, keep: boolean, playing: boolean): Mark[] {
  const time = playing ? Math.max(0, now - REACTION) : now;
  const rest = marks.filter((m) => m.time < time - 1e-3 || m.time > now + 1e-3);
  const next = [...rest, { time, keep }].sort((a, b) => a.time - b.time);
  // Egymás után kétszer ugyanaz nem jelent semmit.
  return next.filter((mark, i) => mark.keep !== (next[i - 1]?.keep ?? true));
}

/** A nem kellő részek. */
export function dropped(marks: readonly Mark[], total: number): Range[] {
  return marks.flatMap((mark, i) => {
    const to = marks[i + 1]?.time ?? total;
    return !mark.keep && to - mark.time > 0.05 ? [{ from: mark.time, to }] : [];
  });
}

/** Ki beszél, átszámolva a kész videó idejére: melyik kamera képe kell. `swap`, ha a kamera épp a másik embert mutatja, mint akihez közel van. */
export function marksOfTurns(turns: readonly { time: number; camera: 1 | 2 }[], clips: readonly Clip[], main: string, swap: boolean): Mark[] {
  const marks: Mark[] = [];
  const own = ({ camera }: { camera: 1 | 2 }) => (camera === 1) !== swap;
  let start = 0;
  for (const clip of clips) {
    if (clip.sourceId !== main || clip.fixed || clip.freeze) {
      marks.push({ time: start, keep: true });
    } else {
      const at = [...turns].reverse().find(({ time }) => time <= clip.in) ?? turns[0];
      if (at) marks.push({ time: start, keep: own(at) });
      for (const turn of turns) if (turn.time > clip.in && turn.time < clip.out) marks.push({ time: start + (turn.time - clip.in) / speedOf(clip), keep: own(turn) });
    }
    start += clipLength(clip);
  }
  return marks.filter((mark, i) => mark.keep !== (marks[i - 1]?.keep ?? true));
}
