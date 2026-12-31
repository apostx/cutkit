import { describe, expect, it } from 'vitest';
import { NO_CHAPTERS, chapterAt, chapterProblems, chapterText, placeChapters, type Chapters } from '../src/model/chapters';
import { cropAround, cropWindow, shortSize } from '../src/model/shorts';
import { removeRanges } from '../src/model/timeline';
import type { Clip, Source } from '../src/model/types';
import { fitText } from '../src/picture/thumbnail';

const clip = (sourceId: string, from: number, to: number): Clip => ({ id: `${sourceId}${from}`, sourceId, in: from, out: to, muted: false });

describe('fejezetek', () => {
  const clips = [clip('a', 0, 100), clip('b', 0, 60)];
  const chapters: Chapters = { intro: 'Eleje', items: [chapterAt(clips, 120, 'Vége')!, chapterAt(clips, 40, 'Közepe')!] };
  const text = (list: Clip[]) => chapterText(placeChapters(chapters, list));

  it('sorba rendezi, és az elejére mindig kerül egy', () => {
    expect(text(clips)).toBe('0:00 Eleje\n0:40 Közepe\n2:00 Vége');
  });

  it('későbbi vágás után is ugyanahhoz a jelenethez tartozik', () => {
    expect(text(removeRanges(clips, [{ from: 10, to: 25 }]))).toBe('0:00 Eleje\n0:25 Közepe\n1:45 Vége');
    // Ha magát a kezdetet vágták ki, a következő megmaradt résznél van.
    expect(text(removeRanges(clips, [{ from: 35, to: 50 }]))).toBe('0:00 Eleje\n0:35 Közepe\n1:45 Vége');
    // Ha a felvételt teljesen törölték, a fejezete is eltűnik.
    expect(text([clips[0]])).toBe('0:00 Eleje\n0:40 Közepe');
  });

  it('szól, ha a YouTube nem fogadná el', () => {
    expect(chapterProblems(placeChapters(chapters, clips), 160)).toEqual([]);
    expect(chapterProblems(placeChapters(NO_CHAPTERS, clips), 160).join()).toContain('Legalább 3');
    const short = { ...chapters, items: [...chapters.items, chapterAt(clips, 45, 'Rövid')!] };
    expect(chapterProblems(placeChapters(short, clips), 160).join()).toContain('rövidebb: 0:40');
  });

  it('cím nélkül is ad használható sort', () => {
    expect(chapterText([{ id: null, at: 0, title: '' }, { id: 'x', at: 3725, title: ' ' }])).toBe('0:00 1. rész\n1:02:05 2. rész');
  });
});

describe('Shorts', () => {
  it('fekvő képből álló ablakot vág, álló képnél nem vesz el a szélekből', () => {
    const wide = cropWindow(1920, 1080);
    expect(wide.height).toBe(1);
    expect((wide.width * 1920) / 1080).toBeCloseTo(9 / 16);
    expect(cropWindow(1080, 1920)).toEqual({ width: 1, height: 1 });
    expect(cropWindow(1080, 2400).height).toBeLessThan(1);
  });

  it('az ablak a megadott pont köré kerül, de a képen belül marad', () => {
    expect(cropAround(0.5, 0.3)).toBeCloseTo(0.5);
    expect(cropAround(0, 0.3)).toBe(0);
    expect(cropAround(1, 0.3)).toBe(1);
    expect(cropAround(0.8, 1)).toBe(0.5);
  });

  it('a méret a felvételhez igazodik', () => {
    const source = (width: number, height: number) => ({ width, height }) as Source;
    expect(shortSize(source(3840, 2160))).toEqual({ width: 1080, height: 1920 });
    expect(shortSize(source(1280, 720))).toEqual({ width: 720, height: 1280 });
  });
});

it('bélyegkép felirata: a lehető legnagyobb betű, legfeljebb három sorban', () => {
  const measure = (line: string, size: number) => line.length * size * 0.55;
  const short = fitText('Wow', 1000, 600, measure);
  expect(short).toEqual({ size: 120, lines: ['Wow'] });
  const long = fitText('Így vágok meg egy hosszú videót tíz perc alatt', 1000, 600, measure);
  expect(long.lines.length).toBeLessThanOrEqual(3);
  long.lines.forEach((line) => expect(measure(line, long.size)).toBeLessThanOrEqual(1000));
  expect(long.lines.join(' ')).toBe('Így vágok meg egy hosszú videót tíz perc alatt');
  expect(fitText('Megszentségteleníthetetlenségeskedéseitekért', 300, 600, measure).size).toBeGreaterThan(0);
});
