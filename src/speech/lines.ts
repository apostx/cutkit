import type { Range } from '../audio/silence';
import type { Word } from './recognizer';

/** Egyszerre látszó felirat: pár szó, amit egy pillantással el lehet olvasni. */
export interface Line {
  from: number;
  to: number;
  text: string;
  /** Volt benne olyan szó, amiben a felismerő nem volt biztos. */
  unsure: boolean;
  /** Mikor hangzanak el a szavai. */
  spoken: Range[];
}

/** Ennél rövidebb szünethez nem igazítunk: az csak egy zárhang. */
const PAUSE = 0.25;
/** Ennyinél messzebbre nem húzunk el egy szót. */
const REACH = 1.2;

/**
 * A felismerő tudja, a szünet melyik oldalára esik egy szó, de a kezdetét akár fél másodperccel elvétheti.
 * A szünet utáni első szó a beszéd valódi kezdetére, az előtte lévő vége a szünet elejére kerül.
 */
export function snapWords<T extends Word>(words: readonly T[], silences: readonly Range[]): T[] {
  const out = words.map((w) => ({ ...w }));
  for (const silence of silences) {
    if (silence.to - silence.from < PAUSE) continue;
    const middle = (silence.from + silence.to) / 2;
    const after = out.findIndex((w) => (w.from + w.to) / 2 > middle);
    const next = out[after];
    const last = out[after < 0 ? out.length - 1 : after - 1];
    if (last && last.to < silence.from) last.to = Math.min(silence.from, last.to + REACH);
    else if (last && last.to > silence.from) last.to = Math.max(silence.from, last.from + 0.1);
    if (next && Math.abs(next.from - silence.to) < REACH) {
      next.from = silence.to;
      next.to = Math.max(next.to, next.from + 0.1);
    }
  }
  return out;
}

export interface LineShape {
  letters: number;
  /** Ennyi ideig lehet kint egy sor, másodperc. */
  longest: number;
}
/** Shortsra: pár szó egyszerre, nagyban. */
export const SHORT_LINES: LineShape = { letters: 28, longest: 2.8 };
/** Rendes videóra és feliratfájlba: két sornyi, kényelmesen olvasható szöveg. */
export const LONG_LINES: LineShape = { letters: 76, longest: 6 };
const SHORTEST = 0.5;
/** Ekkora szünetben a felirat eltűnik, különben a következőig kint marad. */
const GAP = 0.6;
const LINGER = 0.25;
/** Ennyire biztos szónál már nem kérjük, hogy nézd át. Magyar próbán a szavak 16%-át jelöli meg, és azzal a hibák 60%-át eltalálja. */
export const SURE = 0.9;

export function toLines(words: readonly Word[], total: number, { letters: most, longest }: LineShape = SHORT_LINES): Line[] {
  const groups: Word[][] = [];
  const letters = (group: Word[]) => group.reduce((sum, w) => sum + w.text.length + 1, -1);
  for (const word of words) {
    const group = groups[groups.length - 1];
    const last = group?.[group.length - 1];
    const fits = last
      && letters(group) + 1 + word.text.length <= most
      && word.to - group[0].from <= longest
      && word.from - last.to < GAP
      && !/[.?!…]$/.test(last.text)
      && !(/[,;:]$/.test(last.text) && letters(group) >= most / 2);
    if (fits) group.push(word);
    else groups.push([word]);
  }
  // Egyetlen rövid szó ne maradjon magára a mondat végén.
  for (let i = groups.length - 1; i > 0; i--) {
    const [group, before] = [groups[i], groups[i - 1]];
    const last = before[before.length - 1];
    if (group.length === 1 && before.length > 2 && letters(group) + letters(before) + 1 > most && !/[.?!…,;:]$/.test(last.text) && group[0].from - last.to < GAP) {
      group.unshift(before.pop()!);
    }
  }
  return groups.map((group, i) => {
    const from = group[0].from;
    const end = group[group.length - 1].to;
    const next = groups[i + 1]?.[0].from ?? total;
    const to = next - end < GAP ? next : end + LINGER;
    return {
      from, to: Math.min(total, next, Math.max(to, from + SHORTEST)),
      text: group.map((w) => w.text).join(' '),
      unsure: group.some((w) => w.sure < SURE),
      spoken: group.map((w) => ({ from: w.from, to: w.to })),
    };
  }).filter((line) => line.to - line.from > 0.05);
}
