import { describe, expect, it } from 'vitest';
import { historyReducer, emptyHistory } from '../src/model/history';
import { suggestChapters, suggestShorts } from '../src/model/suggest';
import { removeRanges, totalDuration } from '../src/model/timeline';
import { balance, toSrt } from '../src/model/srt';
import { spokenWords, type PlacedTitle } from '../src/model/titles';
import { NO_TRANSCRIPT, addHeard, findFillers, placeWords, toSentences, unheard, wordCuts, type Transcript } from '../src/model/transcript';
import type { Clip } from '../src/model/types';
import { addHums } from '../src/speech/hums';
import { LONG_LINES, toLines } from '../src/speech/lines';

const clip = (from: number, to: number, more: Partial<Clip> = {}): Clip => ({ id: `${from}`, sourceId: 'a', in: from, out: to, muted: false, ...more });
const word = (text: string, from: number, to: number, more = {}) => ({ text, from, to, sure: 1, ...more });
/** „Jó napot. [1 mp] Hát ööö kezdjük. [0,6 mp] Most jön a lényeg.” */
const spoken = [
  word('Jó', 1, 1.3), word('napot.', 1.3, 1.9), word('Hát', 2.9, 3.1), word('ööö', 3.3, 3.8, { hum: true }), word('kezdjük.', 4, 4.6),
  word('Most', 5.2, 5.5), word('jön', 5.5, 5.8), word('a', 5.8, 5.9), word('lényeg.', 5.9, 6.5),
];
const transcript = addHeard(NO_TRANSCRIPT, [clip(0, 10)], spoken);
const texts = (clips: Clip[], t: Transcript = transcript) => placeWords(t, clips).map(({ word: w }) => w.text).join(' ');

describe('leírt szöveg', () => {
  it('a vágást követi: a kivágott szavak eltűnnek, a sorrend és a sebesség számít', () => {
    expect(texts([clip(5, 10), clip(0, 2.5)])).toBe('Most jön a lényeg. Jó napot.');
    const fast = placeWords(transcript, [clip(5, 7, { speed: 2 })]);
    expect(fast[0].at.from).toBeCloseTo(0.1);
    expect(fast[3].at.to).toBeCloseTo(0.75);
  });
  it('csak azt kéri, amit még nem írt le, és a felvétel idejéhez illeszti az új szavakat', () => {
    expect(unheard([clip(2, 14), clip(20, 21, { sourceId: 'b' })], transcript).map((s) => [s.sourceId, s.in, s.out])).toEqual([['a', 10, 14], ['b', 20, 21]]);
    expect(unheard([clip(3, 10.3)], transcript)).toEqual([]); // ennyiért nem indul el
    const more = addHeard(transcript, [clip(10, 14), clip(20, 21, { sourceId: 'b' })], [word('Vége.', 1, 2), word('Másik', 4.2, 4.8)]);
    expect(more.words.slice(-2).map((w) => [w.sourceId, w.from, w.text])).toEqual([['a', 11, 'Vége.'], ['b', 20.2, 'Másik']]);
  });
  it('visszavonáskor a szöveg megmarad, csak a vágás áll vissza', () => {
    let history = historyReducer(emptyHistory, { type: 'commit', change: { clips: [clip(0, 10)] } });
    history = historyReducer(history, { type: 'commit', change: { clips: [clip(0, 5)] } });
    history = historyReducer(history, { type: 'learn', learn: () => ({ transcript }) });
    history = historyReducer(history, { type: 'undo' });
    expect(history.present.clips[0].out).toBe(10);
    expect(history.present.transcript).toBe(transcript);
  });
});

describe('vágás szövegből', () => {
  const clips = [clip(0, 10)];
  const placed = placeWords(transcript, clips);
  const strike = (...names: string[]) => new Set(placed.filter(({ word: w }) => names.includes(w.text)).map(({ key }) => key));
  const after = (marked: Set<string>, on = clips, words = placed) => removeRanges(on, wordCuts(words, marked, on));

  it('egy mondat helyén természetes szünet marad', () => {
    expect(toSentences(placed).map((s) => s.length)).toEqual([2, 3, 4]);
    const [cut, ...rest] = wordCuts(placed, strike('Hát', 'ööö', 'kezdjük.'), clips);
    expect(rest).toEqual([]);
    expect(cut.from).toBeCloseTo(2.1); // 0,2 mp az előző szó után…
    expect(cut.to).toBeCloseTo(5.05); // …és 0,15 a következő előtt
    expect(texts(after(strike('Hát', 'ööö', 'kezdjük.')))).toBe('Jó napot. Most jön a lényeg.');
  });
  it('összefüggő beszédben pontosan a szó esik ki', () => {
    expect(wordCuts(placed, strike('jön'), clips)).toEqual([{ from: 5.5, to: 5.8 }]);
    expect(texts(after(strike('ööö')))).toBe('Jó napot. Hát kezdjük. Most jön a lényeg.');
  });
  it('a hosszú, beszéd nélküli jelenet megmarad', () => {
    const long = placeWords(addHeard(NO_TRANSCRIPT, [clip(0, 30)], [word('Nézd.', 1, 2), word('Szép.', 20, 21)]), [clip(0, 30)]);
    const cuts = wordCuts(long, new Set(long.map(({ key }) => key)), [clip(0, 30)]);
    expect(cuts.map(({ from, to }) => [from, +to.toFixed(2)])).toEqual([[0, 2.1], [19.9, 21.1]]);
  });
  it('az intróba és az outróba nem vág bele', () => {
    const film = [clip(0, 1.2, { id: 'i', sourceId: 'i', fixed: 'intro' }), clip(0.9, 7), clip(0, 1, { id: 'o', sourceId: 'o', fixed: 'outro' })];
    const words = placeWords(transcript, film);
    const left = after(new Set(words.map(({ key }) => key)), film, words);
    expect(left.filter((c) => c.fixed)).toHaveLength(2);
    expect(totalDuration(left)).toBeCloseTo(2.2);
  });
  it('a töltelékszavakat számolja, a jelentéssel is bírókat külön', () => {
    const more = placeWords(addHeard(transcript, [clip(10, 20)], [word('Hát,', 1, 1.2), word('Ugye', 2, 2.2), word('hátra', 3, 3.3), word('Hmm.', 4, 4.5)]), [clip(0, 20)]);
    expect(findFillers(more).map((f) => [f.name, f.hum, f.keys.length])).toEqual([['ööö', true, 2], ['hát', false, 2], ['ugye', false, 1]]);
  });
});

describe('hezitálás a hangból', () => {
  const RATE = 16_000;
  /** Magánhangzó: zöngeimpulzusok két rezonátoron. */
  const vowel = (first: number, second: number, seconds: number) => {
    const out = new Float32Array(Math.round(seconds * RATE));
    for (let i = 0; i < out.length; i += Math.round(RATE / 125)) out[i] = 1;
    for (const [hz, width] of [[first, 80], [second, 110], [2500, 160]]) {
      const pull = Math.exp((-Math.PI * width) / RATE);
      let [a, b] = [0, 0];
      for (let i = 0; i < out.length; i++) {
        const v = out[i] * (1 - pull) + 2 * pull * Math.cos((2 * Math.PI * hz) / RATE) * a - pull * pull * b;
        [b, a] = [a, v];
        out[i] = v;
      }
    }
    const top = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    return out.map((v) => (v / top) * 0.4);
  };
  const place = (parts: [number, Float32Array][], seconds: number) => {
    const sound = Float32Array.from({ length: seconds * RATE }, (_, i) => Math.sin(i * 12.9898) * 1e-4);
    for (const [at, part] of parts) part.forEach((v, i) => { sound[Math.round(at * RATE) + i] += v; });
    return sound;
  };
  const words = [word('Szóval', 0.5, 1), word('kezdjük', 3, 3.6)];
  const speech: [number, Float32Array][] = [[0.5, vowel(700, 1100, 0.5)], [3, vowel(600, 1800, 0.6)]];
  const hums = (...extra: [number, Float32Array][]) => addHums(words, place([...speech, ...extra], 5)).filter((w) => w.hum);

  it('a kitartott ö-t megtalálja, a helyén', () => {
    const [hum, ...rest] = hums([1.6, vowel(520, 1450, 0.5)]);
    expect(rest).toEqual([]);
    expect(Math.abs(hum.from - 1.6)).toBeLessThan(0.05);
    expect(Math.abs(hum.to - 2.1)).toBeLessThan(0.05);
  });
  it('más hangzót, rövid hangot és csendet nem néz annak', () => {
    expect(hums([1.6, vowel(700, 1100, 0.5)])).toEqual([]);
    expect(hums([1.6, vowel(300, 2200, 0.5)])).toEqual([]);
    expect(hums([1.6, vowel(520, 1450, 0.15)])).toEqual([]);
    expect(hums()).toEqual([]);
  });
});

describe('javaslatok', () => {
  /** Mondatok egymás után, szavanként 0,4 mp; a mondatok közt 0,3 mp szünet. */
  const say = (sentences: string[]) => {
    let t = 0;
    const words = sentences.flatMap((s) => {
      const list = s.split(' ').map((text) => word(text, t, (t += 0.4)));
      t += 0.3;
      return list;
    });
    return { total: t, placed: placeWords(addHeard(NO_TRANSCRIPT, [clip(0, t)], words), [clip(0, t)]) };
  };
  const about = (topic: string[], n: number) => Array.from({ length: n }, (_, i) => `Itt a ${topic[i % 4]} és a ${topic[(i + 1) % 4]} miatt fontos a ${topic[(i + 2) % 4]}.`);

  it('fejezet ott kezdődik, ahol a téma változik', () => {
    const { placed, total } = say([...about(['kenyér', 'kovász', 'liszt', 'tészta'], 12), ...about(['motor', 'olaj', 'szelep', 'dugattyú'], 12), ...about(['gitár', 'húrok', 'erősítő', 'akkord'], 12)]);
    const ideas = suggestChapters(placed, total);
    expect(ideas.map((c) => Math.round((c.at / total) * 36))).toEqual([0, 12, 24]);
    expect(ideas[1].title).toMatch(/Motor|Olaj|Szelep|Dugattyú/);
  });
  it('egyetlen témánál nem talál ki fejezeteket', () => {
    const { placed, total } = say(about(['kenyér', 'kovász', 'liszt', 'tészta'], 30));
    expect(suggestChapters(placed, total)).toHaveLength(1);
  });
  it('Shortsnak egész mondatokból álló, át nem fedő részeket ad', () => {
    const { placed, total } = say([...about(['kenyér', 'kovász', 'liszt', 'tészta'], 20), 'Tudtad, hogy miért kel meg a tészta?', ...about(['kenyér', 'kovász', 'liszt', 'tészta'], 20)]);
    const ideas = suggestShorts(placed);
    expect(ideas[0]).toMatchObject({ text: 'Tudtad, hogy miért kel meg a tészta?', why: 'kérdéssel indul' });
    const starts = toSentences(placed).map((s) => s[0].at.from);
    for (const idea of ideas) {
      expect(starts).toContain(idea.from);
      expect(idea.to - idea.from).toBeGreaterThanOrEqual(15);
      expect(idea.to).toBeLessThanOrEqual(total);
    }
    ideas.forEach((a, i) => ideas.slice(i + 1).forEach((b) => expect(a.to <= b.from || a.from >= b.to).toBe(true)));
  });
});

it('a kiemelt szó a beszédet követi, átírt sornál is végigér', () => {
  const placed = (text: string): PlacedTitle => ({
    from: 10, to: 12,
    title: { id: 'f', sourceId: 'a', time: 0, length: 2, style: 'caption', text, sub: '', color: '#fff', spoken: [{ from: 0, to: 0.4 }, { from: 0.5, to: 1 }, { from: 1.2, to: 1.8 }] },
  });
  expect(spokenWords(placed('egy kettő három')).map((w) => [w.index, w.from, w.to])).toEqual([[0, 10, 10.5], [1, 10.5, 11.2], [2, 11.2, 12]]);
  const edited = spokenWords(placed('egy kettő'));
  expect(edited.map((w) => w.index)).toEqual([0, 1]);
  expect(edited[1].from).toBeGreaterThan(10.3);
  expect(edited[1].to).toBe(12);
  expect(spokenWords(placed(' '))).toEqual([]);
});

describe('feliratfájl', () => {
  const line = (text: string, from: number, to: number): PlacedTitle => ({ from, to, title: { id: text, sourceId: 'a', time: from, length: to - from, style: 'subtitle', text, sub: '', color: '#fff' } });

  it('SRT: számozás, idő, két sorba tördelve, üres sorok nélkül', () => {
    const long = 'Sziasztok, ma megmutatom, hogyan tisztítsd meg az objektívet.';
    expect(toSrt([line('Jó napot!', 0.5, 2), line('  ', 2, 3), line(long, 3661.25, 3665)])).toBe(
      '1\r\n00:00:00,500 --> 00:00:02,000\r\nJó napot!\r\n\r\n2\r\n01:01:01,250 --> 01:01:05,000\r\nSziasztok, ma megmutatom,\r\nhogyan tisztítsd meg az objektívet.\r\n');
    expect(balance('Megszentségteleníthetetlenségeskedéseitekértmegint')).toHaveLength(1);
  });
  it('rendes videón hosszabb sorok, de olvasható ideig', () => {
    const words = 'ez egy jó hosszú mondat amiben nincs semmilyen írásjel és csak megy tovább és tovább amíg el nem fogy a levegő'.split(' ').map((text, i) => word(text, i * 0.3, i * 0.3 + 0.3));
    const lines = toLines(words, 10, LONG_LINES);
    expect(lines.length).toBeLessThan(toLines(words, 10).length);
    for (const l of lines) {
      expect(l.text.length).toBeLessThanOrEqual(76);
      expect(l.to - l.from).toBeLessThanOrEqual(7);
    }
    expect(lines.map((l) => l.text).join(' ')).toBe(words.map((w) => w.text).join(' '));
  });
});
