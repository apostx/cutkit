import type { Range } from '../audio/silence';
import { wordCuts, type PlacedWord } from './transcript';
import type { Clip } from './types';

/** Egy nekifutás: a szavak [first, last] sorszáma a leírt szövegben. */
export interface Take extends Range {
  first: number;
  last: number;
  text: string;
}

export interface Retake {
  id: string;
  takes: Take[];
  /** Annyira hasonlítanak, hogy szinte biztosan ugyanaz a mondat. */
  sure: boolean;
}

/** Ennyi szón és időn belül kell újrakezdeni. */
const REACH = 90;
const LONGEST = 60;
/** Ekkora szünet után új nekifutás kezdődhet, pont nélkül is. */
const PAUSE = 0.25;
const OPENING = 4;
const ALIKE = 0.5;
const SAME = 0.7;

/** Kisbetűs, ékezet és írásjel nélküli alak: a felismerő ezekben téved a leggyakrabban. */
export const fold = (text: string) => text.toLocaleLowerCase('hu').normalize('NFD').replace(/[^\p{L}\d]/gu, '');

/** Ugyanaz a szó-e, egy-két elnézett betűvel is. */
function close(a: string, b: string): boolean {
  if (a === b) return true;
  const most = Math.min(a.length, b.length) >= 8 ? 2 : Math.min(a.length, b.length) >= 4 ? 1 : 0;
  if (Math.abs(a.length - b.length) > most) return false;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + Number(a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length] <= most;
}

/** A leghosszabb közös szósor; `end` a `b` utolsó egyező szava. */
function common(a: readonly string[], b: readonly string[]): { count: number; end: number } {
  const table = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) table[i][j] = close(a[i], b[j]) ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  let end = -1;
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (close(a[i], b[j]) && table[i][j] === table[i + 1][j + 1] + 1) {
      end = j;
      i++;
      j++;
    } else if (table[i + 1][j] >= table[i][j + 1]) i++;
    else j++;
  }
  return { count: table[0][0], end };
}

/**
 * A többször elmondott mondatok. Ott kezdődik új nekifutás, ahol egy szünet vagy mondatvég után megint ugyanaz a pár szó
 * hangzik el, és a folytatás is hasonló; a félbehagyott mondat a teljesnek az eleje.
 */
export function findRetakes(placed: readonly PlacedWord[]): Retake[] {
  const at = placed.map((_, i) => i).filter((i) => !placed[i].word.hum && fold(placed[i].word.text));
  const words = at.map((i) => fold(placed[i].word.text));
  const starts = at.map((i, n) => n === 0 || /[.?!…]["”’)]*$/.test(placed[at[n - 1]].word.text) || placed[i].at.from - placed[at[n - 1]].at.to >= PAUSE);
  const next = (p: number): { q: number; score: number; end: number } | null => {
    for (let q = p + 2; q < Math.min(words.length - 1, p + REACH); q++) {
      if (!starts[q]) continue;
      if (placed[at[q]].at.from - placed[at[p]].at.from > LONGEST) return null;
      if (!close(words[p], words[q]) && !close(words[p + 1], words[q + 1])) continue;
      const first = words.slice(p, q);
      const opening = Math.min(OPENING, first.length);
      if (common(first.slice(0, opening), words.slice(q, q + opening + 1)).count < Math.max(2, opening - 1)) continue;
      const { count, end } = common(first, words.slice(q, q + first.length + 4));
      // Két szónyi egyezés még lehet véletlen: olyankor legyenek elég hosszúak, és álljon meg közöttük a beszéd.
      if (count < 3 && (words[p] + words[p + 1]).length < 9) continue;
      const score = count / first.length;
      if (score >= ALIKE) return { q, score, end: q + end };
    }
    return null;
  };
  const out: Retake[] = [];
  for (let p = 0; p < words.length - 2;) {
    const chain: { start: number; score: number; end: number }[] = [];
    for (let found = starts[p] ? next(p) : null; found; found = next(found.q)) chain.push({ start: found.q, score: found.score, end: found.end });
    if (chain.length === 0) {
      p++;
      continue;
    }
    // Az utolsó nekifutás a saját mondata végéig tart.
    let end = chain[chain.length - 1].end;
    while (end < words.length - 1 && !starts[end + 1]) end++;
    const bounds = [p, ...chain.map(({ start }) => start)];
    const takes = bounds.map((start, i): Take => {
      const first = at[start];
      const last = i < bounds.length - 1 ? at[bounds[i + 1]] - 1 : at[end];
      return { first, last, from: placed[first].at.from, to: placed[last].at.to, text: placed.slice(first, last + 1).filter(({ word }) => !word.hum).map(({ word }) => word.text).join(' ') };
    });
    out.push({ id: placed[at[p]].key, takes, sure: chain.every(({ score, start }, i) => score >= SAME && start - bounds[i] >= OPENING) });
    p = end + 1;
  }
  return out;
}

/** Mit kell kivágni, hogy minden mondatból csak a választott változat maradjon. */
export function retakeCuts(placed: readonly PlacedWord[], kept: readonly { retake: Retake; take: number }[], clips: readonly Clip[]): Range[] {
  const marked = new Set(kept.flatMap(({ retake, take }) => retake.takes.flatMap(({ first, last }, i) => (i === take ? [] : placed.slice(first, last + 1).map(({ key }) => key)))));
  return wordCuts(placed, marked, clips);
}
