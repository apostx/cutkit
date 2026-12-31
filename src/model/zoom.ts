import type { Segment } from './types';

/** Ráközelítés a vágások elrejtéséhez. */
export interface Zoom {
  on: boolean;
  /** Ide közelít, a kép szélességének és magasságának arányában (0–1). */
  x: number;
  y: number;
}

/** Ennél kisebb különbség hibának tűnne, nem szándékos képváltásnak. */
export const ZOOM = 1.15;
/** Alapból a kép közepe fölé, mert beszélős videónál ott az arc. */
export const NO_ZOOM: Zoom = { on: false, x: 0.5, y: 0.4 };

/** Ugrik-e a kép a két darab között: ugyanaz a felvétel, de nem ott folytatódik. */
const jumps = (a: Segment, b: Segment) => a.sourceId === b.sourceId && Math.abs(a.out - b.in) > 1e-3;

/** Darabonként: közelítve legyen-e. Minden ugrásnál vált, új felvételnél alaphelyzetből indul. */
export function zoomPlan(clips: readonly Segment[]): boolean[] {
  const plan: boolean[] = [];
  clips.forEach((clip, i) => {
    const previous = clips[i - 1];
    if (!previous || previous.sourceId !== clip.sourceId) plan.push(false);
    else plan.push(jumps(previous, clip) ? !plan[i - 1] : plan[i - 1]);
  });
  return plan;
}

export const countJumps = (clips: readonly Segment[]) => clips.filter((clip, i) => i > 0 && jumps(clips[i - 1], clip)).length;

/** A képnek ez a része látszik közelítéskor, 0–1 között. */
export const zoomWindow = ({ x, y }: Pick<Zoom, 'x' | 'y'>) => ({ left: x * (1 - 1 / ZOOM), top: y * (1 - 1 / ZOOM), size: 1 / ZOOM });
