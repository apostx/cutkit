import type { Signal } from './claps';
import type { Range } from './silence';

/** Egy tapssal megjelölt baki az idősávon. */
export interface Blooper {
  /** Lehetséges kezdetek, a tapshoz legközelebbitől visszafelé. */
  starts: number[];
  /** A javasolt kezdet sorszáma. */
  start: number;
  /** Itt folytatódik a videó. */
  to: number;
  /** A taps helye. */
  clap: number;
  /** Megvan, melyik mondatot kezdte újra: ugyanúgy hangzik a taps utáni kezdet. */
  matched: boolean;
}

/** Ennyi szünet után már új mondat kezdődhet. */
const PAUSE = 0.3;
/** Ha nincs egyező mondatkezdet, ekkora szünetig megyünk vissza. */
const LONG_PAUSE = 0.6;
/** Ennél távolabbi kezdetet nem ajánlunk fel. */
const REACH = 45;
/** Ugyanannak a mondatnak a két változata ez alatt van, különbözőké 0,7 felett (lásd voiceprint.ts). */
const SAME = 0.62;
/** A megmaradó levegő az előző mondat után és az új kezdet előtt. */
const AFTER = 0.2;
const BEFORE = 0.15;

/**
 * Megkeresi, mit kell kivágni a tapsok körül. A baki a tapsig tart, az eleje a kérdés: ott kezdődik, ahol
 * ugyanazt a mondatot először mondták, mint a taps után. Ha ilyen nincs, az utolsó hosszabb szünetnél.
 */
export function findBloopers(
  signals: readonly Signal[], silences: readonly Range[], total: number, distance: (a: number, b: number) => number,
): Blooper[] {
  const pauses = silences.filter(({ from, to }) => to - from >= PAUSE);
  const found: Blooper[] = [];
  for (const signal of signals) {
    const floor = found[found.length - 1]?.to ?? 0;
    const quiet = silences.find(({ from, to }) => to > signal.to + 0.05 && from < signal.to + 0.6);
    const resume = quiet ? quiet.to : signal.to + 0.3;
    const last = resume > total - 0.3;

    // Mondatkezdetek a taps előtt. A közvetlenül előtte lévő szünet nem az: utána csak a taps jön.
    const onsets = pauses
      .filter(({ to }) => to < signal.from - 0.3 && to > floor + BEFORE + PAUSE && to > signal.from - REACH)
      .map((pause) => ({ at: pause.to, cut: Math.max(floor, Math.min(pause.to - 0.1, pause.from + AFTER)), pause: pause.to - pause.from }));
    if (floor > signal.from - REACH) onsets.unshift({ at: floor && floor + BEFORE, cut: floor, pause: Infinity });
    if (onsets.length === 0) onsets.push({ at: signal.from - REACH, cut: signal.from - REACH, pause: 0 });
    onsets.reverse();

    const gaps = onsets.map(({ at }) => (last ? Infinity : distance(at, resume)));
    const closest = gaps.indexOf(Math.min(...gaps));
    const matched = gaps[closest] < SAME;
    const long = onsets.findIndex(({ pause }) => pause >= LONG_PAUSE);
    found.push({
      starts: onsets.map(({ cut }) => cut),
      start: matched ? closest : Math.max(long, 0),
      to: last ? total : Math.max(resume - BEFORE, signal.to + 0.1),
      clap: signal.from,
      matched,
    });
  }
  return found;
}

export const blooperRange = (b: Blooper): Range => ({ from: b.starts[b.start], to: b.to });
