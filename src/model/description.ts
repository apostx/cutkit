import { chapterText, type PlacedChapter } from './chapters';

/** A YouTube legfeljebb ennyi karaktert enged a leírásba. */
export const LONGEST_DESCRIPTION = 5000;

/** A teljes leírás: miről szól a videó, a fejezetek, és a minden videónál ugyanaz a rész (linkek, elérhetőség). */
export function composeDescription(about: string, chapters: readonly PlacedChapter[], standing: string): string {
  // Egyetlen fejezetet a YouTube nem jelenít meg, csak zavarna.
  const list = chapters.length > 1 ? chapterText(chapters) : '';
  return [about.trim(), list, standing.trim()].filter(Boolean).join('\n\n');
}
