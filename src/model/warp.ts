/** Fokozatos tempóváltás: a darab nem ugrik másik sebességre, hanem átmegy bele. */
export type WarpKind = 'up' | 'down' | 'slow-middle' | 'fast-middle';

export const WARPS: { id: WarpKind; name: string; about: string }[] = [
  { id: 'up', name: 'Begyorsul', about: 'Rendes tempóból négyszeresre.' },
  { id: 'down', name: 'Lelassul', about: 'Négyszeres tempóból rendesre.' },
  { id: 'slow-middle', name: 'A közepe lassú', about: 'A legjobb pillanat harmadára lassul, aztán megy tovább.' },
  { id: 'fast-middle', name: 'A közepe gyors', about: 'Az unalmas közepén átszalad.' },
];

const FAST = 4;
const SLOW = 1 / 3;

const ease = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

/** Sebesség a darab adott pontján (0–1). */
export function warpSpeed(kind: WarpKind, at: number): number {
  const middle = Math.min(ease((at - 0.1) / 0.25), ease((0.9 - at) / 0.25));
  switch (kind) {
    case 'up': return FAST ** ease(at);
    case 'down': return FAST ** ease(1 - at);
    case 'slow-middle': return SLOW ** middle;
    case 'fast-middle': return FAST ** middle;
  }
}

const STEPS = 2000;

/** A felvétel ideje → a kész darab ideje, másodpercben, a darab elejétől; és a teljes új hossz. */
export function warpTime(kind: WarpKind, length: number): { at: (time: number) => number; total: number } {
  const sums = new Float64Array(STEPS + 1);
  for (let i = 0; i < STEPS; i++) sums[i + 1] = sums[i] + length / STEPS / warpSpeed(kind, (i + 0.5) / STEPS);
  return {
    total: sums[STEPS],
    at: (time) => {
      const x = Math.min(1, Math.max(0, time / length)) * STEPS;
      const i = Math.min(STEPS - 1, Math.floor(x));
      return sums[i] + (sums[i + 1] - sums[i]) * (x - i);
    },
  };
}
