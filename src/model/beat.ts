import { loopPosition, type Song } from '../audio/music';
import { clipLength, speedOf } from './timeline';
import type { Clip, Source } from './types';

/** Az ütemek a kész videó idejében; rövid zenénél az ismétlésekkel együtt. */
export function songBeats(beats: readonly number[], song: Song, total: number): number[] {
  // Az ismétlés ott kezdődik újra, ahol a loopPosition nullára ugrik.
  let period = song.duration;
  for (let t = song.duration; t > 0; t -= 0.01) if (loopPosition(song, t) >= loopPosition(song, t - 0.01)) period = t; else break;
  const inside = beats.filter((b) => b < period);
  const out: number[] = [];
  for (let start = 0; start < total && period > 0.5; start += period) out.push(...inside.map((b) => start + b));
  return out.filter((b) => b < total + 10);
}

/** Ennél rövidebb darab nem lesz. */
const SHORTEST = 0.35;

/**
 * A vágásokat a zene ütemére teszi azzal, hogy a darabok végét hosszabbítja vagy rövidíti. `every`: ennyi ütemenként
 * vált; ha null, mindegyik a hozzá legközelebbi ütemre kerül. Ami nem `movable`, annak a hossza marad. Amihez nincs elég felvétel, az rövidebb lesz.
 */
export function cutToBeats(clips: readonly Clip[], beats: readonly number[], sources: ReadonlyMap<string, Pick<Source, 'duration'>>, every: number | null, movable: (clip: Clip) => boolean = () => true): Clip[] {
  let start = 0;
  return clips.map((clip, i) => {
    const length = clipLength(clip);
    const begin = start;
    start += length;
    if (clip.fixed || i === clips.length - 1 || !movable(clip)) return clip;
    const speed = speedOf(clip);
    const most = clip.freeze ? Infinity : ((sources.get(clip.sourceId)?.duration ?? clip.out) - clip.in) / speed;
    const fits = beats.filter((b) => b - begin >= SHORTEST && b - begin <= most + 1e-6);
    if (fits.length === 0) return clip;
    const ahead = beats.filter((b) => b > begin + 0.05);
    const target = every === null
      ? fits.reduce((best, b) => (Math.abs(b - begin - length) < Math.abs(best - begin - length) ? b : best))
      : [...fits].reverse().find((b) => b <= (ahead[every - 1] ?? Infinity) + 1e-6) ?? fits[0];
    start = target;
    const next = target - begin;
    return clip.freeze ? { ...clip, speed: (clip.out - clip.in) / next } : { ...clip, out: clip.in + next * speed };
  });
}
