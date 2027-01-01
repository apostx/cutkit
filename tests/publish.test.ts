import { describe, expect, it } from 'vitest';
import { composeDescription } from '../src/model/description';
import { fitInto, tighten } from '../src/model/limit';
import { copyDesign, isPlain, newDesign, newText } from '../src/model/thumbs';
import { clipLength, stillClip } from '../src/model/timeline';
import { endSpots } from '../src/picture/endscreen';

describe('mentés megadott méretre', () => {
  const hd = { width: 1920, height: 1080 };
  const size = (fit: ReturnType<typeof fitInto>, seconds: number) => ((fit.bitrate + fit.audio) * seconds) / 8e6;
  it('sosem lépi túl a kért méretet, és ahogy szűkül a hely, kisebb lesz a felbontás', () => {
    const heights = [500, 100, 25, 8].map((mb) => {
      const fit = fitInto(mb, 600, hd, 30, 12e6, true);
      expect(size(fit, 600)).toBeLessThanOrEqual(mb * 0.96);
      return fit.height;
    });
    expect(heights).toEqual([...heights].sort((a, b) => b - a));
    expect(heights[0]).toBe(1080);
    expect(heights[3]).toBe(360);
  });
  it('bőséges helynél az eredeti marad, és nem pazarol', () => {
    const fit = fitInto(500, 20, hd, 30, 12e6, true);
    expect(fit).toMatchObject({ width: 1920, height: 1080, bitrate: 12e6, audio: 192_000, poor: false });
  });
  it('ha mégsem fér bele: kevés túllépésnél csak az adatból enged, soknál a felbontásból is', () => {
    const first = { width: 1280, height: 720, bitrate: 1e6 };
    expect(tighten(first, 0.95)).toEqual({ width: 1280, height: 720, bitrate: 893_000 });
    expect(tighten(first, 0.25)).toEqual({ width: 640, height: 360, bitrate: 940_000 });
  });
  it('szól, ha már csúnya lenne, álló videónál is jól számol, és hang nélkül mindent a kép kap', () => {
    expect(fitInto(5, 3600, hd, 30, 12e6, true).poor).toBe(true);
    const portrait = fitInto(25, 120, { width: 2160, height: 3840 }, 30, 40e6, false);
    expect(portrait.audio).toBe(0);
    expect(portrait.height / portrait.width).toBeCloseTo(16 / 9, 1);
    expect(portrait.width % 2 + portrait.height % 2).toBe(0);
  });
});

describe('leírás', () => {
  const chapters = [{ id: null, at: 0, title: 'Bevezető' }, { id: 'a', at: 65, title: 'Indulás' }];
  it('sorrend: miről szól, fejezetek, állandó rész; az üres rész kimarad', () => {
    expect(composeDescription(' Őszi túra. ', chapters, 'instagram.com/en\n')).toBe('Őszi túra.\n\n0:00 Bevezető\n1:05 Indulás\n\ninstagram.com/en');
    expect(composeDescription('', chapters.slice(0, 1), 'link')).toBe('link');
    expect(composeDescription('', chapters.slice(0, 1), '')).toBe('');
  });
});

describe('záróképernyő', () => {
  for (const layout of ['one', 'two'] as const) {
    it(`${layout}: a helyek 16:9-esek vagy kerekek, a képen belül vannak, és nem takarják egymást`, () => {
      const ratio = 16 / 9;
      const spots = endSpots(layout, ratio);
      for (const s of spots) {
        expect(Math.min(s.x, s.y, 1 - s.x - s.width, 1 - s.y - s.height)).toBeGreaterThan(0);
        expect((s.width * ratio) / s.height).toBeCloseTo(s.round ? 1 : 16 / 9);
      }
      spots.forEach((a, i) => spots.slice(i + 1).forEach((b) => {
        expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
      }));
    });
  }
  it('a belőle készült darab pont olyan hosszú, amennyit kértek', () => {
    expect(clipLength(stillClip('v', 20))).toBeCloseTo(20);
  });
});

it('bélyegkép-tervek: az új felirat nem a meglévőre kerül, a másolat külön él', () => {
  const design = newDesign('a', 3);
  expect(isPlain(design)).toBe(true);
  expect(newText(design.texts).y).toBe(0);
  const copy = copyDesign(design);
  expect([copy.id === design.id, copy.texts[0].id === design.texts[0].id]).toEqual([false, false]);
  expect(copy).toMatchObject({ sourceId: 'a', time: 3 });
});
