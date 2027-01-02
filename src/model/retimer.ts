import { clipLength } from './timeline';
import type { Segment } from './types';

/** Ennyin belül két idő ugyanaz; a kerekítések összeadva is jóval kisebbek. */
const SAME = 1e-4;

/** A szakaszok határai, ugyanúgy összeadva, ahogy a mentés is teszi. */
const edges = (segments: readonly Segment[]) => {
  const out = [0];
  for (const s of segments) out.push(out[out.length - 1] + clipLength(s));
  return out;
};

/**
 * A mentés a vágásokat a képkockák határára igazítja, darabonként legfeljebb egy kockányit. Sok vágás után ez összeadódik:
 * ami az idővonal szerint van elhelyezve (felirat, kitakarás, átmenet), annak vele kell mozdulnia. `before` idejéből
 * `after` idejét adja; a vágásra eső idő pontosan a vágáson marad.
 */
export function retimer(before: readonly Segment[], after: readonly Segment[]): (time: number) => number {
  const [from, to] = [edges(before), edges(after)];
  if (from.length !== to.length || from.every((t, i) => t === to[i])) return (time) => time;
  const last = from.length - 1;
  return (time) => {
    if (!Number.isFinite(time) || time <= 0) return time;
    if (time >= from[last]) return to[last] + (time - from[last]);
    let [low, high] = [0, last];
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (from[middle] <= time) low = middle;
      else high = middle;
    }
    if (time - from[low] < SAME) return to[low];
    if (from[high] - time < SAME) return to[high];
    return to[low] + ((time - from[low]) * (to[high] - to[low])) / (from[high] - from[low]);
  };
}
