import { formatTime } from './format';
import { clipLength, locate, newId, speedOf } from './timeline';
import type { Clip } from './types';

/** Fejezet kezdete. A felvétel idejéhez kötjük, így későbbi vágások után is a helyén marad. */
export interface Chapter {
  id: string;
  sourceId: string;
  time: number;
  title: string;
}

export interface Chapters {
  /** A 0:00-nál kezdődő fejezet címe; a YouTube mindig kér egyet az elejére. */
  intro: string;
  items: Chapter[];
}

export const NO_CHAPTERS: Chapters = { intro: 'Bevezető', items: [] };

export interface PlacedChapter {
  /** Null az automatikus első fejezetnél. */
  id: string | null;
  at: number;
  title: string;
}

/** A YouTube szabályai: support.google.com/youtube/answer/9884579 */
const SHORTEST = 10;
const FEWEST = 3;

export function chapterAt(clips: readonly Clip[], time: number, title = ''): Chapter | null {
  const position = locate(clips, time);
  return position && { id: newId(), sourceId: clips[position.index].sourceId, time: position.sourceTime, title };
}

/** Hol van most a fejezet eleje? Ha pont azt a részt kivágták, a következő megmaradt darab elején. */
function place(clips: readonly Clip[], chapter: Chapter): number | null {
  let start = 0;
  let next: { at: number; distance: number } | null = null;
  for (const clip of clips) {
    if (clip.sourceId === chapter.sourceId) {
      if (chapter.time >= clip.in - 1e-3 && chapter.time < clip.out) return start + Math.max(0, chapter.time - clip.in) / speedOf(clip);
      const distance = clip.in - chapter.time;
      if (distance > 0 && (!next || distance < next.distance)) next = { at: start, distance };
    }
    start += clipLength(clip);
  }
  return next?.at ?? null;
}

export function placeChapters({ intro, items }: Chapters, clips: readonly Clip[]): PlacedChapter[] {
  const placed = items
    .flatMap((chapter): PlacedChapter[] => {
      const at = place(clips, chapter);
      return at === null ? [] : [{ id: chapter.id, at, title: chapter.title }];
    })
    .sort((a, b) => a.at - b.at);
  return [{ id: null, at: 0, title: intro }, ...placed];
}

/** A YouTube leírásába illeszthető lista. */
export const chapterText = (list: readonly PlacedChapter[]) =>
  list.map(({ at, title }, i) => `${formatTime(at, false)} ${title.trim() || `${i + 1}. rész`}`).join('\n');

/** Miért nem fogadná el a YouTube? Üres, ha minden rendben. */
export function chapterProblems(list: readonly PlacedChapter[], total: number): string[] {
  const problems: string[] = [];
  if (list.length < FEWEST) problems.push(`Legalább ${FEWEST} fejezet kell, most ${list.length} van.`);
  // A YouTube egész másodperceket lát, ezért mi is azokkal számolunk.
  const short = list.filter(({ at }, i) => Math.floor(list[i + 1]?.at ?? total) - Math.floor(at) < SHORTEST);
  if (short.length > 0) {
    problems.push(`Egy fejezet legalább ${SHORTEST} másodperc legyen. Ennél rövidebb: ${short.map(({ at }) => formatTime(at, false)).join(', ')}.`);
  }
  return problems;
}
