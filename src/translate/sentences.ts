import type { Range } from '../audio/silence';
import { LONG_LINES, toLines, type Line } from '../speech/lines';

export interface Sentence extends Range {
  text: string;
}

/** Ekkora szünet után akkor is új mondat jön, ha nincs írásjel. */
const PAUSE = 1.5;
/** Ennél hosszabb egyben már rosszul fordul. */
const LONGEST = 280;

/** A felirat sorai mondatokká összefűzve: a fordító egész mondatokból dolgozik jól. */
export function toSentences(lines: readonly (Range & { text: string })[]): Sentence[] {
  const out: Sentence[] = [];
  for (const { from, to, text } of lines) {
    const clean = text.trim();
    if (!clean) continue;
    const last = out[out.length - 1];
    if (last && !/[.?!…]["”»)]?$/.test(last.text) && from - last.to < PAUSE && last.text.length + clean.length < LONGEST) {
      last.text += ` ${clean}`;
      last.to = to;
    } else {
      out.push({ from, to, text: clean });
    }
  }
  return out;
}

const MEASURES = /(?<!\p{L})(deci|dl|deka|dkg|kiló|kg|liter|mázsa|hektár|forint|ft|fok|ezer|millió|milliárd|fél|negyed|másfél|tucat)(?!\p{L}{4})/iu;

/** Ahol a fordító méréseim szerint a legtöbbet téved: számok, mértékek, nevek. Ezt a sort nézze át az ember. */
export function risky(text: string): boolean {
  const words = text.trim().split(/\s+/);
  const names = words.some((word, i) => i > 0 && /^\p{Lu}\p{Ll}/u.test(word) && !/[.?!…:]["”»)]?$/.test(words[i - 1]));
  return names || /\d/.test(text) || MEASURES.test(text);
}

/** A németnél a számok és a nevek rendben vannak, a „like” gomb viszont hasonlóvá („ähnlich”) lesz. */
export const riskyEnglish = (text: string) => /\blikes?\b/i.test(text) && /\b(button|hit|press|smash|leave|give|drop|click)\b/i.test(text);

/** A lefordított mondat sorokra tördelve, a szavai a mondat idejében elosztva. */
export function timed(sentence: Sentence, translated: string, total: number, unsure = risky(sentence.text)): Line[] {
  const words = translated.trim().split(/\s+/).filter(Boolean);
  const letters = words.reduce((sum, w) => sum + w.length + 1, 0);
  const length = sentence.to - sentence.from;
  let before = 0;
  const spread = words.map((text) => {
    const from = sentence.from + (length * before) / letters;
    before += text.length + 1;
    return { text, from, to: sentence.from + (length * before) / letters, sure: 1 };
  });
  return toLines(spread, Math.min(total, sentence.to), LONG_LINES).map((line) => ({ ...line, unsure }));
}
