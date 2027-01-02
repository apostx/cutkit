import type { WaveStore } from '../media/waves';
import { clipLength, gainOf, isMuted, speedOf } from './timeline';
import type { Segment, Source } from './types';

/** Mozgó hanghullám a képen, a videó saját hangjából. */
export interface SoundWave {
  color: string;
  place: 'top' | 'middle' | 'bottom';
}

/** Ennyi hangerőt tárolunk a kész videó egy másodpercére. */
export const LEVELS = 30;

/** A kész videó hangereje pillanatonként, 0–255. Zene és narráció nincs benne: a hullám a beszédet mutatja. */
export function waveLevels(segments: readonly Segment[], sources: ReadonlyMap<string, Source>, waves: Pick<WaveStore, 'height'>): Uint8Array<ArrayBuffer> {
  const total = segments.reduce((sum, s) => sum + clipLength(s), 0);
  const out = new Uint8Array(Math.ceil(total * LEVELS) + 1);
  let start = 0;
  for (const segment of segments) {
    const length = clipLength(segment);
    const source = sources.get(segment.sourceId)!;
    if (!isMuted(segment) && source.hasAudio) {
      const speed = speedOf(segment);
      for (let i = Math.ceil(start * LEVELS); i < (start + length) * LEVELS && i < out.length; i++) {
        const at = segment.in + (i / LEVELS - start) * speed;
        const level = waves.height(source, at, Math.min(segment.out, at + speed / LEVELS)) ?? 0;
        out[i] = Math.round(255 * Math.min(1, level * Math.min(1, gainOf(segment))));
      }
    }
    start += length;
  }
  return out;
}

/** Ugyanaz, de előbb megvárja, hogy minden szelet hangja meg legyen mérve: mentéshez. */
export async function fullLevels(segments: readonly Segment[], sources: ReadonlyMap<string, Source>, waves: WaveStore) {
  for (const s of segments) if (!isMuted(s)) await waves.ready(sources.get(s.sourceId)!, s.in, s.out);
  return waveLevels(segments, sources, waves);
}

/** A hangerő görbéje más idővonalon; `at` a régi idő helye az újban, és csak századmásodpercekkel tér el tőle. */
export const moveLevels = (levels: Uint8Array<ArrayBufferLike>, at: (time: number) => number): Uint8Array =>
  levels.map((_, i) => levels[Math.max(0, Math.round(2 * i - at(i / LEVELS) * LEVELS))] ?? 0);

/** Az oszlopok magassága egy pillanatban, 0–1: középen a mostani hang, kifelé egyre régebbi, mint a vízbe dobott kő gyűrűi. */
export function waveBars(levels: Uint8Array, time: number, count: number): number[] {
  const at = (t: number) => {
    const i = t * LEVELS;
    const low = Math.floor(i);
    const [a, b] = [levels[low] ?? 0, levels[low + 1] ?? 0];
    return (a + (b - a) * (i - low)) / 255;
  };
  const middle = (count - 1) / 2;
  return Array.from({ length: count }, (_, i) => {
    const away = Math.abs(i - middle);
    return time - away / LEVELS < 0 ? 0 : at(time - away / LEVELS) ** 0.8 * (1 - 0.65 * (away / middle) ** 2);
  });
}
