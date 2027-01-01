import type { Range } from '../audio/silence';
import { clipLength, clipStart, continues, speedOf } from './timeline';
import type { Clip } from './types';

/** Választható küszöbök, másodperc. A gyors tempójú videók 10 alatt, a nyugodt beszélgetősek 20–30 körül váltanak. */
export const PATIENCE = [10, 20, 30] as const;

/** Ahol magától a vágástól vált a kép: minden darab eleje, ami nem az előző folytatása. */
export const cutTimes = (clips: readonly Clip[]) => clips.flatMap((clip, i) => (i > 0 && !continues(clips[i - 1], clip) ? [clipStart(clips, i)] : []));

/** A felvétel egy pillanata a kész videóban; ahol kétszer szerepel, ott mindkétszer. */
export const onTimeline = (clips: readonly Clip[], sourceId: string, time: number): number[] => clips.flatMap((clip, i) => (
  clip.sourceId === sourceId && time >= clip.in && time < clip.out ? [clipStart(clips, i) + (time - clip.in) / speedOf(clip)] : []));

/** A hosszú részek, ahol a képen nem történik semmi; az intró és az outró kimarad. */
export function dullParts(clips: readonly Clip[], events: readonly number[], longest: number): Range[] {
  const total = clips.reduce((sum, c) => sum + clipLength(c), 0);
  const from = clips[0]?.fixed === 'intro' ? clipLength(clips[0]) : 0;
  const to = clips.length > 1 && clips[clips.length - 1].fixed === 'outro' ? total - clipLength(clips[clips.length - 1]) : total;
  const marks = [from, ...events.filter((t) => t > from && t < to).sort((a, b) => a - b), to];
  return marks.slice(1).flatMap((end, i) => (end - marks[i] > longest ? [{ from: marks[i], to: end }] : []));
}
