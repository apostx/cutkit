import { describe, expect, it } from 'vitest';
import { duckAt } from '../src/audio/duck';
import { chapterCards } from '../src/model/chapters';
import { findText } from '../src/model/find';
import { cutTimes, dullParts, onTimeline } from '../src/model/pace';
import { findRetakes, retakeCuts } from '../src/model/retakes';
import { hushed, placeWords, wordRanges, type SpokenWord } from '../src/model/transcript';
import type { Clip } from '../src/model/types';

const clip = (from: number, to: number, more: Partial<Clip> = {}): Clip => ({ id: `${from}`, sourceId: 'a', in: from, out: to, muted: false, ...more });
/** Szavak 0,3 másodpercenként; a | egy fél másodperces szünet. */
function say(text: string): SpokenWord[] {
  let at = 0;
  return text.split(' ').flatMap((word) => {
    if (word === '|') {
      at += 0.5;
      return [];
    }
    at += 0.3;
    return [{ sourceId: 'a', text: word, from: at - 0.3, to: at - 0.05, sure: 1 }];
  });
}
const place = (text: string) => placeWords({ words: say(text), heard: [] }, [clip(0, 100)]);

describe('ismételt mondatok', () => {
  it('a félbehagyott és a háromszor elkezdett mondatot is megtalálja, elnézett szavakkal', () => {
    const [found, ...more] = findRetakes(place('Jó napot! | Ma elmegyünk a piacra | Ma elmegyünk a piacra és veszünk | Ma elmegyünk a piarcra, és veszünk paradicsomot. | Aztán hazajövünk.'));
    expect(more).toEqual([]);
    expect(found.sure).toBe(true);
    expect(found.takes.map(({ text }) => text)).toEqual(['Ma elmegyünk a piacra', 'Ma elmegyünk a piacra és veszünk', 'Ma elmegyünk a piarcra, és veszünk paradicsomot.']);
  });
  it('a hasonlóan kezdődő, de más mondat nem ismétlés', () => {
    expect(findRetakes(place('Ez egy nagyon szép templom a tizenkettedik századból. Ez egy nagyon régi híd, amin még ma is járnak az autók.'))).toEqual([]);
    expect(findRetakes(place('Igen. | Igen. | Nagyon jó.'))).toEqual([]);
  });
  it('amit nem választottak, kikerül, a közbeszólással együtt', () => {
    const placed = place('Helló! | Ma megmutatom a | na még egyszer | Ma megmutatom a kertet. | Gyertek!');
    const [retake] = findRetakes(placed);
    const [last] = retakeCuts(placed, [{ retake, take: 1 }], [clip(0, 100)]);
    expect(last.from).toBeLessThan(placed[1].at.from);
    expect(last.to).toBeLessThanOrEqual(placed[7].at.from);
    expect(last.to).toBeGreaterThan(placed[6].at.to);
    const [first] = retakeCuts(placed, [{ retake, take: 0 }], [clip(0, 100)]);
    expect(first.from).toBeGreaterThan(placed[6].at.to - 0.01);
  });
});

describe('keresés és kisípolás', () => {
  const placed = place('Az Árvíztűrő tükörfúrógép jó. A tükör eltört, a tükörfúrógép nem.');
  const words = (query: string) => findText(placed, query).map((keys) => keys.map((key) => placed.find((p) => p.key === key)!.word.text).join(' '));
  it('ékezet és kisbetű nem számít, a szó eleje vagy közepe is elég', () => {
    expect(words('arviz')).toEqual(['Árvíztűrő']);
    expect(words('furogep')).toEqual(['tükörfúrógép', 'tükörfúrógép']);
    expect(words('a tukor')).toEqual(['A tükör', 'a tükörfúrógép']);
    expect(words('tükör eltört a')).toEqual(['tükör eltört, a']);
    expect(words(' ')).toEqual([]);
  });
  it('az egymás melletti szavak egy sípszót kapnak', () => {
    const ranges = wordRanges(placed, new Set([placed[1].key, placed[2].key, placed[6].key]));
    expect(ranges.length).toBe(2);
    expect(ranges[0].from).toBeCloseTo(placed[1].at.from - 0.04);
    expect(ranges[0].to).toBeCloseTo(placed[2].at.to + 0.04);
  });
  it('a kisípolt szó alatt a videó hangja elhallgat, mellette nem halkul', () => {
    const items = [{ from: 2, to: 3, duck: 'mute' as const }];
    expect([1.9, 2, 2.5, 3, 3.1].map((t) => duckAt(items, t))).toEqual([1, 0, 0, 0, 1]);
  });
  it('a feliratba csillag kerül, az írásjel marad', () => {
    const { words: list } = hushed({ words: say('Ez a titok, érted?'), heard: [] }, [{ sourceId: 'a', from: 0.6, to: 0.9 }]);
    expect(list.map(({ text }) => text)).toEqual(['Ez', 'a', '***,', 'érted?']);
  });
});

describe('tempó és fejezetcímek', () => {
  const clips = [clip(0, 5, { fixed: 'intro', sourceId: 'i' }), clip(0, 30), clip(30, 40, { id: 'b' }), clip(60, 90)];
  it('a folytatódó darabhatár nem váltás', () => expect(cutTimes(clips)).toEqual([5, 45]));
  it('a hosszú részek az események között vannak, az intró kimarad', () => {
    expect(dullParts(clips, [...cutTimes(clips), 20, 60], 20)).toEqual([{ from: 20, to: 45 }]);
    expect(dullParts(clips, [...cutTimes(clips), 20, 60], 10)).toEqual([{ from: 5, to: 20 }, { from: 20, to: 45 }, { from: 45, to: 60 }, { from: 60, to: 75 }]);
  });
  it('a felvétel ideje a kész videóban', () => expect(onTimeline(clips, 'a', 65)).toEqual([50]));
  it('a fejezetcím a helyén jelenik meg, a bevezetőé és a kézzel írt névtábla melletti nem', () => {
    const chapters = { intro: 'Bevezető', shown: true, items: [{ id: 'x', sourceId: 'a', time: 10, title: 'Első' }, { id: 'y', sourceId: 'a', time: 70, title: 'Második' }, { id: 'z', sourceId: 'a', time: 80, title: ' ' }] };
    const cards = chapterCards(chapters, clips, [], '#fff');
    expect(cards.map(({ from, title }) => [from, title.text])).toEqual([[15.3, 'Első'], [55.3, 'Második']]);
    expect(chapterCards(chapters, clips, [{ ...cards[0], from: 16, to: 20 }], '#fff').map(({ title }) => title.text)).toEqual(['Második']);
    expect(chapterCards({ ...chapters, shown: false }, clips, [], '#fff')).toEqual([]);
  });
});
