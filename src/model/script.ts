import { formatTime } from './format';
import { toSentences, type PlacedWord } from './transcript';
import type { PlacedTitle } from './titles';

/** Ekkora szünet vagy ennyi mondat után új bekezdés kezdődik. */
const [PAUSE, SENTENCES] = [1.6, 6];

interface Spoken {
  from: number;
  to: number;
  text: string;
}

/** A leírt beszéd mondatai; ha nincs, a (behozott vagy kijavított) felirat sorai. A kijavított felirat a pontosabb. */
export const spokenLines = (words: readonly PlacedWord[], subtitles: readonly PlacedTitle[]): Spoken[] => (subtitles.length > 0
  ? subtitles.filter(({ title }) => title.text.trim()).map(({ from, to, title }) => ({ from, to, text: title.text.trim() }))
  : toSentences(words.filter(({ word }) => !word.hum)).map((list) => ({ from: list[0].at.from, to: list[list.length - 1].at.to, text: list.map(({ word }) => word.text).join(' ') })));

/** Az elhangzott szöveg bekezdésekben, a fejezetcímekkel; `stamps`: minden bekezdés elején az idő. */
export function scriptOf(lines: readonly Spoken[], chapters: readonly { at: number; title: string }[], stamps: boolean): string {
  const out: string[] = [];
  let part: Spoken[] = [];
  const titles = chapters.length > 1 ? [...chapters] : [];
  const close = () => {
    if (part.length) out.push(`${stamps ? `[${formatTime(part[0].from, false)}] ` : ''}${part.map(({ text }) => text).join(' ')}`);
    part = [];
  };
  lines.forEach((line, i) => {
    if (titles[0] && titles[0].at <= line.from + 0.5) {
      close();
      // Ha két fejezet közt nem beszél senki, mindkettő címe kiíródik.
      while (titles[0] && titles[0].at <= line.from + 0.5) out.push(`## ${titles.shift()!.title}`);
    } else if (part.length >= SENTENCES && /[.!?…]$/.test(lines[i - 1].text) || (i > 0 && line.from - lines[i - 1].to > PAUSE)) {
      close();
    }
    part.push(line);
  });
  close();
  return out.join('\n\n');
}
