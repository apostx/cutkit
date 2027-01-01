import { describe, expect, it } from 'vitest';
import { placeCovers } from '../src/model/covers';
import { weigh } from '../src/model/importance';
import { EMPTY_PROJECT, swapClip } from '../src/model/project';
import { mistakeCuts, promptParts } from '../src/model/prompter';
import { suggestTeasers } from '../src/model/suggest';
import { cutsFor, findSpare, lengthAfter, planTarget } from '../src/model/target';
import { addTeaser, anchor, gentlePace, reorder, totalDuration } from '../src/model/timeline';
import { placeWords, type SpokenWord } from '../src/model/transcript';
import type { Clip } from '../src/model/types';

const clip = (from: number, to: number, more: Partial<Clip> = {}): Clip => ({ id: `${from}`, sourceId: 'a', in: from, out: to, muted: false, ...more });
const spans = (clips: readonly Clip[]) => clips.map((c) => [Number(c.in.toFixed(2)), Number(c.out.toFixed(2))]);
/** Szavak 0,3 másodpercenként; a | egy fél másodperces szünet. */
function say(text: string): SpokenWord[] {
  let at = 0;
  return text.split(/\s+/).flatMap((word) => {
    if (word === '|') {
      at += 0.5;
      return [];
    }
    at += 0.3;
    return [{ sourceId: 'a', text: word, from: at - 0.3, to: at - 0.05, sure: 1 }];
  });
}
const placed = (text: string) => {
  const words = say(text);
  const clips = [clip(0, words[words.length - 1].to + 0.5)];
  return { clips, words: placeWords({ words, heard: [] }, clips) };
};
const BREAD = `Sziasztok, üdv nálam! | Ma kenyeret sütünk otthon. | A kenyérhez liszt, víz és élesztő kell. | A liszt legyen finomliszt, abból szép kenyeret sütünk. | Tegnap egyébként esett az eső nálunk. |
 Az élesztőt langyos vízben futtatjuk fel. | A tésztát tíz percig dagasztjuk, mert a kenyér ettől lesz puha. | A szomszéd kutyája hangosan ugatott reggel. | A kenyeret forró sütőben sütjük. | Kész a kenyér! | Sziasztok, jövő héten találkozunk!`;

describe('célhossz', () => {
  it('a témától távoli mondat hagyható el legkönnyebben; az eleje és a vége marad', () => {
    const list = weigh(placed(BREAD).words);
    const order = list.filter((s) => s.weight !== null).sort((a, b) => a.weight! - b.weight!).map((s) => s.text);
    expect(order.slice(0, 2).sort()).toEqual(['A szomszéd kutyája hangosan ugatott reggel.', 'Tegnap egyébként esett az eső nálunk.']);
    expect([list[0], list[1], list[list.length - 1]].every((s) => s.weight === null)).toBe(true);
  });
  it('kérdést és választ, illetve ráutaló folytatást nem választ szét', () => {
    const list = weigh(placed('Egy. | Kettő. | Mennyi liszt kell? | Fél kiló elég lesz bele. | A kutya ugat. | Ezért csukjuk be az ajtót. | Három. | Négy.').words);
    expect(list.map((s) => s.weight === null)).toEqual([true, true, true, true, true, false, true, true]);
  });
  it('előbb a szünetek, aztán egy kis gyorsítás, végül mondatok; annyit vesz ki, amennyi kell', () => {
    const { clips, words } = placed(BREAD);
    const total = totalDuration(clips);
    const spare = findSpare(words, [{ from: 5, to: 7.5 }], clips);
    expect(planTarget(total, spare, words, clips)).toMatchObject({ silence: 'none', speed: 1 });
    expect(planTarget(total - 2, spare, words, clips)).toMatchObject({ silence: 'long', speed: 1, sentences: new Set() });
    expect(planTarget(total - 3.5, spare, words, clips).speed).toBeGreaterThan(1);
    const hard = planTarget(total - 7, spare, words, clips);
    expect(hard.sentences.size).toBeGreaterThan(0);
    expect(lengthAfter(hard, cutsFor(hard, spare, words, clips), clips)).toBeLessThanOrEqual(total - 6.5);
    expect(planTarget(1, spare, words, clips).sentences.size).toBeLessThan(spare.sentences.length);
  });
  it('az ismételt mondatból az utolsó marad', () => {
    const { clips, words } = placed('Ma megmutatom, hogyan kell. | Ma megmutatom, hogyan kell kenyeret sütni otthon. | Kezdjük a liszttel.');
    const spare = findSpare(words, [], clips);
    expect(spare.retakes).toMatchObject({ count: 1, keys: words.slice(0, 4).map((w) => w.key) });
  });
});

describe('átrendezés', () => {
  const clips = [clip(0, 10), clip(20, 30)];
  it('a részek új sorrendben jönnek, a hossz nem változik', () => {
    const next = reorder(clips, [4, 8, 15], [0, 2, 1, 3]);
    expect(spans(next)).toEqual([[0, 4], [8, 10], [20, 25], [4, 8], [25, 30]]);
    expect(totalDuration(next)).toBe(20);
    expect(new Set(next.map((c) => c.id)).size).toBe(next.length);
  });
  it('az eredeti sorrend nem hagy felesleges vágást', () => {
    expect(spans(reorder(clips, [4, 8, 15], [0, 1, 2, 3]))).toEqual([[0, 10], [20, 30]]);
  });
});

describe('ízelítő', () => {
  const clips = [clip(0, 2, { id: 'i', fixed: 'intro', sourceId: 'i' }), clip(0, 20), clip(30, 40)];
  const made = addTeaser(clips, 12, 15, { kind: 'black', length: 0.5 });
  it('a videó elejére másolja a részt, az eredeti is megmarad', () => {
    expect(spans(made)).toEqual([[10, 13], [0, 2], [0, 20], [30, 40]]);
    expect(made[0].teaser).toBe(true);
    expect(made[1].dissolve).toEqual({ kind: 'black', length: 0.5 });
    expect(new Set(made.map((c) => c.id)).size).toBe(4);
  });
  it('másodszorra lecseréli az előzőt', () => {
    const again = addTeaser(made.filter((c) => !c.teaser), 4, 6, null);
    expect(spans(again)).toEqual([[2, 4], [0, 2], [0, 20], [30, 40]]);
    expect(again[1].dissolve).toBeUndefined();
  });
  it('a címek és a többi az eredeti helyén marad, a kitakarás viszont az ízelítőben is ott van', () => {
    expect(anchor(made, { sourceId: 'a', time: 11 })).toEqual({ at: 16, missed: 0 });
    const cover = { id: 'c', sourceId: 'a', time: 11, length: 4, shape: 'square' as const, fill: 'black' as const, size: 0.2, points: [{ sourceId: 'a', time: 11, x: 0.5, y: 0.5 }] };
    expect(placeCovers([cover], made).map(({ from, to, copy }) => [from, to, copy])).toEqual([[16, 20, undefined], [1, 3, true]]);
  });
  it('az ízelítő átalakítása nem viszi el a videó címeit', () => {
    const title = { id: 't', sourceId: 'a', time: 11 } as never;
    const next = swapClip({ ...EMPTY_PROJECT, clips: made, titles: [title] }, made[0].id, { id: 'uj', duration: 3 });
    expect(next.titles).toEqual([title]);
    expect(next.clips[0]).toMatchObject({ sourceId: 'uj', in: 0, out: 3, teaser: true });
  });
  it('kíváncsivá tevő mondatokat ajánl, de nem a videó elejéről', () => {
    const { words } = placed(`Miért érdemes végignézni? ${BREAD} | Tudtad, hogy ezt a hibát szinte mindenki elköveti? | Ettől lesz kemény a kenyér. | A végén még egy tipp.`);
    const ideas = suggestTeasers(words);
    expect(ideas[0].text).toContain('ezt a hibát');
    expect(ideas.every((i) => i.from > 1)).toBe(true);
  });
});

describe('finom gyorsítás az egész videón', () => {
  it('az intró, az álló kép és a külön beállított tempó marad', () => {
    const clips = [clip(0, 2, { fixed: 'intro' }), clip(0, 11), clip(11, 15, { speed: 4 }), clip(15, 15.004, { freeze: true, speed: 0.002 }), clip(20, 31, { speed: 1.05 })];
    expect(gentlePace(clips, 1.1).map((c) => c.speed)).toEqual([undefined, 1.1, 4, 0.002, 1.1]);
    expect(gentlePace(gentlePace(clips, 1.1), 1).map((c) => c.speed)).toEqual([undefined, undefined, 4, 0.002, undefined]);
  });
});

describe('elrontott mondat a súgógépnél', () => {
  it('a szöveg mondatokra bomlik, és semmi sem vész el belőle', () => {
    const text = 'Sziasztok! Ma sütünk.\n\nKell hozzá: liszt… és víz?! Kezdjük';
    expect(promptParts(text)).toEqual(['Sziasztok! ', 'Ma sütünk.\n\n', 'Kell hozzá: liszt… ', 'és víz?! ', 'Kezdjük']);
    expect(promptParts(text).join('')).toBe(text);
  });
  it('a közeli szünetek között vág: a rossz mondat elejétől az újrakezdésig', () => {
    const silences = [{ from: 4, to: 5 }, { from: 9.5, to: 11 }, { from: 15, to: 15.5 }];
    expect(mistakeCuts([{ from: 5.8, at: 9 }], silences, 30)).toEqual([{ from: 4.2, to: 10.8 }]);
  });
  it('szünet nélkül is vág; az egymás utáni nekifutások egybeolvadnak', () => {
    expect(mistakeCuts([{ from: 5, at: 9 }], [], 30)).toEqual([{ from: 5, to: 9.5 }]);
    expect(mistakeCuts([{ from: 5, at: 9 }, { from: 9, at: 12 }], [], 30)).toEqual([{ from: 5, to: 12.5 }]);
    expect(mistakeCuts([{ from: 0.4, at: 3 }], [{ from: 3.2, to: 4 }], 30)).toEqual([{ from: 0, to: 3.8 }]);
  });
});
