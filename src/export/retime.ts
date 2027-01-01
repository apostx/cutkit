import type { InputVideoTrack } from 'mediabunny';
import { speedOf } from '../model/timeline';

/** Ennél közelebbi időpontok ugyanazt a képkockát jelentik. */
export const SAME = 2e-3;

/** Hol és meddig látszik egy kocka, a szakasz elejétől mérve a kész videóban. */
export interface FrameTiming {
  offset: number;
  duration: number;
}

/** A felgyorsított rész képkockaszáma: annyi, mint a felvételé, de legfeljebb 60. */
export const frameRateOf = async (track: InputVideoTrack) =>
  Math.min(60, Math.max(1, (await track.computePacketStats(120)).averagePacketRate));

/**
 * Megmondja, hová kerül a forrás egy kockája; null, ha kimarad. Eredeti sebességnél csak a széleken vág.
 * Gyorsításnál egyenletes ütemben válogat, különben 8×-osnál másodpercenként 240 kocka jutna a videóba.
 */
export function frameTiming(
  segment: { start: number; end: number; speed?: number }, fps: number,
): (time: number, duration: number) => FrameTiming | null {
  const { start, end } = segment;
  const speed = speedOf(segment);
  if (speed === 1) {
    return (time, duration) => {
      const from = Math.max(time, start);
      const to = Math.min(time + duration, end);
      // Kerekítés miatt a szakasz szélén maradhat egy ezredmásodpercnyi kocka: az nem kell.
      if (end - from < SAME || (duration > 0 && to - from < SAME)) return null;
      return { offset: from - start, duration: Math.max(to - from, 0) };
    };
  }
  const total = (end - start) / speed;
  /** Az adott forrásidőnél nem korábbi első ütem sorszáma. */
  const beat = (time: number) => Math.ceil(((time - start) / speed) * fps - 0.05);
  return (time, duration) => {
    const first = beat(Math.max(time, start));
    const next = beat(Math.min(time + (duration || 1 / fps), end));
    if (next <= first) return null;
    const offset = first / fps;
    const until = next / fps > total - SAME ? total : next / fps;
    return { offset, duration: until - offset };
  };
}

/** Kimerevítésnél a kocka ilyen sűrűn ismétlődik, hogy a rá kerülő cím is folyamatosan mozogjon. */
const REPEAT = 1 / 30;

/** Egy hosszan látszó kocka felosztása egymást követő, rövid kockákra. */
export function repeats({ offset, duration }: FrameTiming): FrameTiming[] {
  const count = Math.max(1, Math.round(duration / REPEAT));
  return Array.from({ length: count }, (_, i) => ({ offset: offset + (duration * i) / count, duration: duration / count }));
}
