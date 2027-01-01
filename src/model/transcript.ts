import type { Range } from '../audio/silence';
import type { Word } from '../speech/recognizer';
import { uncovered } from './faces';
import { clipLength, speedOf } from './timeline';
import type { Clip, Segment } from './types';

/** Egy elhangzott szó, a felvétel idejében. */
export interface SpokenWord extends Word {
  sourceId: string;
  /** Nem szó, hanem hezitálás („ööö”), amit a hangból ismertünk fel. */
  hum?: boolean;
}

export interface Transcript {
  words: SpokenWord[];
  /** A felvételek már leírt részei; az itt hiányzó szöveg tényleg csend. */
  heard: (Range & { sourceId: string })[];
}

export const NO_TRANSCRIPT: Transcript = { words: [], heard: [] };

/** Egy szó a kész videó idejében. */
export interface PlacedWord {
  key: string;
  at: Range;
  word: SpokenWord;
}

/** Hol hangzanak el a szavak a mostani vágás szerint. Amit kivágtak, az kimarad. */
export function placeWords({ words }: Transcript, clips: readonly Clip[]): PlacedWord[] {
  const bySource = new Map<string, SpokenWord[]>();
  for (const word of words) {
    const list = bySource.get(word.sourceId);
    if (list) list.push(word);
    else bySource.set(word.sourceId, [word]);
  }
  bySource.forEach((list) => list.sort((a, b) => a.from - b.from));
  const placed: PlacedWord[] = [];
  let start = 0;
  for (const clip of clips) {
    const speed = speedOf(clip);
    const at = (time: number) => start + (Math.min(Math.max(time, clip.in), clip.out) - clip.in) / speed;
    for (const word of bySource.get(clip.sourceId) ?? []) {
      const middle = (word.from + word.to) / 2;
      if (middle < clip.in) continue;
      if (middle >= clip.out) break;
      placed.push({ key: `${clip.id} ${word.from}`, at: { from: at(word.from), to: at(word.to) }, word });
    }
    start += clipLength(clip);
  }
  return placed;
}

/** Ennél rövidebb maradékért nem indítjuk el a felismerőt. */
const CRUMB = 0.4;

/** A vágás azon részei, amiket még nem írtunk le. */
export const unheard = <T extends Segment>(segments: readonly T[], { heard }: Transcript): T[] => uncovered(segments, heard, CRUMB);

/** A frissen leírt szakaszok szavai a meglévőkhöz. A `words` ideje az egymás után fűzött szakaszok elejétől számít. */
export function addHeard(old: Transcript, segments: readonly Segment[], words: readonly (Word & { hum?: boolean })[]): Transcript {
  const fresh: SpokenWord[] = [];
  let start = 0;
  for (const { sourceId, in: from, out } of segments) {
    const end = start + out - from;
    for (const word of words) {
      const middle = (word.from + word.to) / 2;
      if (middle < start || middle >= end) continue;
      const time = (t: number) => Math.min(Math.max(t, start), end) - start + from;
      fresh.push({ ...word, sourceId, from: time(word.from), to: time(word.to) });
    }
    start = end;
  }
  return { words: [...old.words, ...fresh], heard: [...old.heard, ...segments.map((s) => ({ sourceId: s.sourceId, from: s.in, to: s.out }))] };
}

/** Ekkora szünetnél akkor is új mondat kezdődik, ha a felismerő nem tett pontot. */
const LONG_PAUSE = 1.2;
const MOST_WORDS = 40;
const ends = (text: string) => /[.?!…]["”’)]*$/.test(text);

/** A szöveg mondatai. */
export function toSentences(placed: readonly PlacedWord[]): PlacedWord[][] {
  const out: PlacedWord[][] = [];
  for (const word of placed) {
    const sentence = out[out.length - 1];
    const last = sentence?.[sentence.length - 1];
    if (last && !ends(last.word.text) && word.at.from - last.at.to < LONG_PAUSE && sentence.length < MOST_WORDS) sentence.push(word);
    else out.push([word]);
  }
  return out;
}

/** Ennyi szünet marad a vágás helyén, ha eredetileg volt ott. */
const REST = 0.35;
/** Ebből ennyi a következő szó előtt. */
const BEFORE = 0.15;
/** Ennél hosszabb beszéd nélküli részhez nem nyúlunk: ott a kép mutathat valamit. */
const SCENE = 1.5;
const MARGIN = 0.1;

/** Ahol vágni szabad: az intró és az outró kimarad. Az egymás mellett lévő darabok egy szakasz. */
function openParts(clips: readonly Clip[]): Range[] {
  const parts: Range[] = [];
  let start = 0;
  for (const clip of clips) {
    const end = start + clipLength(clip);
    const last = parts[parts.length - 1];
    if (!clip.fixed) {
      if (last && last.to === start) last.to = end;
      else parts.push({ from: start, to: end });
    }
    start = end;
  }
  return parts;
}

/**
 * Mit kell kivágni, hogy a megjelölt szavak eltűnjenek. A két oldal szünetéből annyi marad,
 * hogy a beszéd természetes maradjon; a hosszú, néma jelenetek érintetlenek.
 */
export function wordCuts(placed: readonly PlacedWord[], marked: ReadonlySet<string>, clips: readonly Clip[]): Range[] {
  const parts = openParts(clips);
  const cuts: Range[] = [];
  for (let i = 0; i < placed.length; i++) {
    if (!marked.has(placed[i].key)) continue;
    const first = i;
    while (marked.has(placed[i + 1]?.key) && placed[i + 1].at.from - placed[i].at.to <= SCENE) i++;
    const [start, end] = [placed[first].at.from, placed[i].at.to];
    const part = parts.find((p) => start < p.to && end > p.from);
    if (!part) continue;
    const [previous, next] = [placed[first - 1]?.at.to ?? -1, placed[i + 1]?.at.from ?? Infinity];
    const [before, after] = [Math.max(previous, part.from), Math.min(next, part.to)];
    const [left, right] = [Math.max(0, start - before), Math.max(0, after - end)];
    // A videó legelején és legvégén nem kell szünetet hagyni.
    const [opening, closing] = [previous < part.from, next > part.to];
    const keepRight = closing ? 0 : Math.min(right, opening ? BEFORE : Math.max(BEFORE, REST - left));
    const keepLeft = opening ? 0 : Math.min(left, closing ? REST : REST - Math.min(right, BEFORE));
    cuts.push({
      from: left > SCENE ? start - MARGIN : before + keepLeft,
      to: right > SCENE ? end + MARGIN : after - keepRight,
    });
  }
  return cuts.filter((cut) => cut.to - cut.from > 0.02);
}

const bare = (text: string) => text.toLocaleLowerCase('hu').replace(/[^\p{L}\d-]/gu, '');

/** Hezitálás, aminek sosincs jelentése. */
const HUM = /^(?:[öőó]{2,}|ő{2,}|h?m{2,}|ü?h+m+|ö+h?m+|e{2,}|á{2,}|izé)$/;
/** Ezek lehetnek töltelékek, de jelentésük is; ezért magunktól sosem jelöljük meg. */
const HABITS = ['hát', 'ugye', 'szóval', 'tehát', 'tulajdonképpen', 'igazából', 'mondjuk', 'gyakorlatilag', 'nos', 'na'];

export interface Filler {
  name: string;
  hum: boolean;
  keys: string[];
}

/** A szövegben talált töltelékszavak, a leggyakoribbal kezdve; a hezitálás mindig az első. */
export function findFillers(placed: readonly PlacedWord[]): Filler[] {
  const hums: string[] = [];
  const habits = new Map<string, string[]>();
  for (const { key, word } of placed) {
    const text = bare(word.text);
    if (word.hum || HUM.test(text)) hums.push(key);
    else if (HABITS.includes(text)) habits.set(text, [...(habits.get(text) ?? []), key]);
  }
  return [
    ...(hums.length ? [{ name: 'ööö', hum: true, keys: hums }] : []),
    ...[...habits].map(([name, keys]) => ({ name, hum: false, keys })).sort((a, b) => b.keys.length - a.keys.length),
  ];
}

/** A kisípolt szavak helyén csillagok állnak, hogy a feliratba se kerüljenek bele. */
export function hushed(transcript: Transcript, beeps: readonly (Range & { sourceId: string })[]): Transcript {
  if (beeps.length === 0) return transcript;
  return { ...transcript, words: transcript.words.map((word) => {
    const middle = (word.from + word.to) / 2;
    const covered = beeps.some((b) => b.sourceId === word.sourceId && middle >= b.from && middle <= b.to);
    return covered ? { ...word, text: `***${/[.?!…,;:]*$/.exec(word.text)![0]}`, sure: 1 } : word;
  }) };
}

/** A megjelölt szavak helye egybefüggő részekben, a szélükön egy hajszállal többel. */
export function wordRanges(placed: readonly PlacedWord[], marked: ReadonlySet<string>): Range[] {
  const out: Range[] = [];
  for (const { key, at } of placed) {
    if (!marked.has(key)) continue;
    const last = out[out.length - 1];
    const range = { from: Math.max(0, at.from - 0.04), to: at.to + 0.04 };
    if (last && range.from - last.to < 0.1) last.to = range.to;
    else out.push(range);
  }
  return out;
}
