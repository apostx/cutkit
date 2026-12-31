import { RATE } from './loudness';
import type { Pcm } from './pcm';

/** 5 ms */
const FRAME = RATE / 200;
export const CLAP_STEP = FRAME / RATE;

/** Két taps legalább és legfeljebb ennyire lehet egymástól, másodpercben. */
const NEAREST = 0.12;
const FARTHEST = 0.9;
const toDb = (energy: number) => 10 * Math.log10(energy + 1e-10);

/** 5 ms-onként jegyzi a magas hangok energiáját, mert a taps ezekben üt el leginkább a beszédtől. */
export class ClapListener {
  readonly highs: number[] = [];
  private readonly state = new Float64Array(4);
  private sum = 0;
  private count = 0;
  private readonly b: number[];
  private readonly a: number[];

  constructor() {
    // Másodfokú felüláteresztő, 2 kHz.
    const w = (2 * Math.PI * 2000) / RATE;
    const alpha = Math.sin(w) / Math.SQRT2;
    const scale = 1 + alpha;
    this.b = [(1 + Math.cos(w)) / 2 / scale, -(1 + Math.cos(w)) / scale, (1 + Math.cos(w)) / 2 / scale];
    this.a = [(-2 * Math.cos(w)) / scale, (1 - alpha) / scale];
  }

  add([left, right]: Pcm) {
    const { state: s, a, b } = this;
    for (let i = 0; i < left.length; i++) {
      const x = (left[i] + right[i]) / 2;
      const y = b[0] * x + b[1] * s[0] + b[2] * s[1] - a[0] * s[2] - a[1] * s[3];
      s[1] = s[0]; s[0] = x; s[3] = s[2]; s[2] = y;
      this.sum += y * y;
      if (++this.count === FRAME) {
        this.highs.push(toDb(this.sum / FRAME));
        this.sum = 0;
        this.count = 0;
      }
    }
  }
}

export interface Hit {
  time: number;
  level: number;
}

/** Tapsszerű hangok: hirtelen, erős, és gyorsan elhal. */
export function findHits(highs: readonly number[]): Hit[] {
  const sorted = highs.filter((h) => h > -95).sort((a, b) => a - b);
  if (sorted.length < 40) return [];
  // A beszéd hangos részeinek szintje a magas hangokban.
  const usual = sorted[Math.floor(sorted.length * 0.9)];
  const top = (from: number, to: number) => {
    let max = -100;
    for (let i = Math.max(0, from); i < Math.min(highs.length, to); i++) max = Math.max(max, highs[i]);
    return max;
  };
  const hits: Hit[] = [];
  for (let i = 0; i < highs.length; i++) {
    const level = highs[i];
    if (level < usual + 4 || level < top(i - 12, i + 13)) continue; // ±60 ms-on belül a legerősebb
    // Hirtelen kezdődik: valahol az utolsó 50 ms-ban 15 ms alatt ugrik meg. (Egy sziszegő hang lassabban nő.)
    let onset = -Infinity;
    for (let j = i - 10; j <= i; j++) onset = Math.max(onset, (highs[j] ?? -100) - top(j - 5, j - 2));
    // Csendből jön, és gyorsan el is hal; beszédnél a zárhang után jön a magánhangzó.
    const before = top(i - 28, i - 14);
    const later = top(i + 18, i + 26);
    if (onset < 12 || level - before < 16 || level - later < 10) continue;
    if (hits.length && i * CLAP_STEP - hits[hits.length - 1].time < NEAREST) continue;
    hits.push({ time: i * CLAP_STEP, level });
  }
  return hits;
}

export interface Signal {
  from: number;
  to: number;
}

/** Dupla (vagy tripla) tapsok. A hosszabb sorozat dob vagy taps a közönségtől, az nem jelzés. */
export function findSignals(hits: readonly Hit[]): Signal[] {
  const groups: Hit[][] = [];
  for (const hit of hits) {
    const group = groups[groups.length - 1];
    if (group && hit.time - group[group.length - 1].time <= FARTHEST) group.push(hit);
    else groups.push([hit]);
  }
  return groups.flatMap((all) => {
    if (all.length > 3) return [];
    // Egy-egy kemény mássalhangzó is adhat találatot a taps közelében. A taps hangosabb és egyenletes.
    const loudest = Math.max(...all.map((h) => h.level));
    let group = all.filter((h) => h.level > loudest - 9);
    if (group.length === 3) {
      const [a, b, c] = group;
      const ratio = (c.time - b.time) / (b.time - a.time);
      if (ratio < 0.6 || ratio > 1.6) group = Math.min(a.level, b.level) >= Math.min(b.level, c.level) ? [a, b] : [b, c];
    }
    if (group.length < 2) return [];
    const signal = { from: group[0].time, to: group[group.length - 1].time };
    // Ha a környéken sűrűn vannak hasonló ütések, az zene.
    const others = hits.filter((h) => Math.abs(h.time - signal.from) < 6 && h.level > loudest - 9 && !group.includes(h));
    return others.length >= 4 ? [] : [signal];
  });
}
