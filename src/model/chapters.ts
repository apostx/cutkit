import { formatTime } from './format';
import { anchor, locate, newId, totalDuration } from './timeline';
import type { PlacedTitle } from './titles';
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
  /** A fejezet elején a címe a képen is megjelenik. */
  shown?: boolean;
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

export function placeChapters({ intro, items }: Chapters, clips: readonly Clip[]): PlacedChapter[] {
  const placed = items
    .flatMap((chapter): PlacedChapter[] => {
      const found = anchor(clips, chapter);
      return found ? [{ id: chapter.id, at: found.at, title: chapter.title }] : [];
    })
    .sort((a, b) => a.at - b.at);
  return [{ id: null, at: 0, title: intro }, ...placed];
}

/** Ennyi ideig látszik a fejezet címe. */
const CARD = 3.5;

/** A fejezetcímek névtáblaként. Ahol a közelben már van kézzel írt névtábla, ott az marad. */
export function chapterCards(chapters: Chapters, clips: readonly Clip[], own: readonly PlacedTitle[], color: string): PlacedTitle[] {
  if (!chapters.shown) return [];
  const total = totalDuration(clips);
  return placeChapters(chapters, clips).flatMap(({ id, at, title }): PlacedTitle[] => {
    const [from, to] = [at + 0.3, Math.min(total, at + 0.3 + CARD)];
    if (!id || !title.trim() || to - from < 1 || own.some((t) => t.title.style === 'name' && t.from < to && t.to > from)) return [];
    const chapter = chapters.items.find((c) => c.id === id)!;
    return [{ from, to, title: { id: `fejezet ${id}`, sourceId: chapter.sourceId, time: chapter.time, length: CARD, style: 'name', text: title.trim(), sub: '', color } }];
  });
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
