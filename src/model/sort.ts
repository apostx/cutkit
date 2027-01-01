import type { Range } from '../audio/silence';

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
