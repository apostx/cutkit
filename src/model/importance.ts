import type { Range } from '../audio/silence';
import { HOOK, topical } from './suggest';
import { toSentences, type PlacedWord } from './transcript';

/** Egy mondat, és hogy mennyire nélkülözhető. */
export interface Sentence extends Range {
  keys: string[];
  text: string;
  /** Minél kisebb, annál inkább kimaradhat; null, ha jobb nem hozzányúlni. */
  weight: number | null;
}

/** Ennyi mondat marad érintetlenül az elején és a végén: köszönés, felvezetés, elköszönés. */
const EDGE = 2;
const SHORTEST = 3;
/** Így kezdődik, ami az előző mondat nélkül nem érthető. Az „az” itt nem számít, mert többnyire névelő. */
const LEANING = /^(?:és|de|mert|ezért|azért|tehát|így|úgy|ez|ezt|azt|ennek|annak|ezzel|azzal|ettől|attól|ebből|abból|akkor|aztán|viszont|illetve|vagyis|pedig|hanem|ami|amit|aki)[ ,]/i;

/**
 * Melyik mondat mennyire fontos? A szóhasználatból becsüli: az a mondat a fontos, amelyikben a videó visszatérő témaszavai
 * sűrűn vannak, és ami sok más mondattal rokon. A tartalmat nem érti. 50 magyar lexikoncikken próbálva a legkevésbé
 * fontosnak ítélt ötöddel a bevezető témaszavainak 12,5%-a vész el, találomra választva 20,9%.
 */
export function weigh(placed: readonly PlacedWord[]): Sentence[] {
  const list = toSentences(placed).map((words) => ({
    keys: words.map(({ key }) => key), from: words[0].at.from, to: words[words.length - 1].at.to,
    text: words.filter(({ word }) => !word.hum).map(({ word }) => word.text).join(' '),
  }));
  const bags = list.map(({ text }) => new Set(topical(text.toLocaleLowerCase('hu').replace(/[^\p{L}\d\s-]/gu, '').split(/\s+/))));
  const count = new Map<string, number>();
  for (const bag of bags) for (const stem of bag) count.set(stem, (count.get(stem) ?? 0) + 1);
  return list.map((sentence, i) => {
    const bag = bags[i];
    const words = sentence.text.split(/\s+/).length;
    const before = list[i - 1]?.text ?? '';
    // A kérdés után jön a válasz, a „mert…” pedig az előzőhöz tartozik: ezekből csak az egyiket kivenni zavaró.
    const tied = i < EDGE || i >= list.length - EDGE || before.trim().endsWith('?') || sentence.text.trim().endsWith('?') || LEANING.test(`${list[i + 1]?.text ?? ''} `);
    if (tied) return { ...sentence, weight: null };
    let sum = 0;
    for (const stem of bag) sum += Math.log2(1 + (count.get(stem)! - 1));
    const weight = sum / Math.sqrt(Math.max(SHORTEST, words)) + (HOOK.test(sentence.text) ? 0.5 : 0) + (/\d/.test(sentence.text) ? 0.5 : 0);
    return { ...sentence, weight };
  });
}
