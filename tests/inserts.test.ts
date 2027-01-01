import { describe, expect, it } from 'vitest';
import { insertAt, placeInserts, sliceRange, type Insert } from '../src/model/inserts';
import { removeRanges } from '../src/model/timeline';
import type { Clip } from '../src/model/types';
import { insertBox } from '../src/picture/inserts';

const clips: Clip[] = [{ id: 'a', sourceId: 'a', in: 0, out: 60, muted: false }];
const insert = (time: number, more: Partial<Insert> = {}): Insert => ({ id: `i${time}`, sourceId: 'a', time, length: 5, mediaId: 'm', start: 0, place: 'full', sound: false, ...more });
const spans = (items: Insert[], list = clips) => placeInserts(items, list).map(({ from, to, insert: i }) => [i.id, from, to]);

describe('bevágott képek helye', () => {
  it('a jelenethez kötődik, és a videó végén nem lóg túl', () => {
    expect(spans([insert(20)], removeRanges(clips, [{ from: 5, to: 15 }]))).toEqual([['i20', 10, 15]]);
    expect(spans([insert(20)], removeRanges(clips, [{ from: 10, to: 40 }]))).toEqual([]);
    expect(spans([insert(58)])).toEqual([['i58', 58, 60]]);
    expect(insertAt(clips, 60, 'm', insert(0))!.time).toBeCloseTo(59.8);
  });
  it('egy helyen egy kép van; a sarokban lévő a teljes képes fölé kerül', () => {
    expect(spans([insert(10), insert(12)])).toEqual([['i10', 10, 12], ['i12', 12, 17]]);
    expect(spans([insert(10, { place: 'top-left' }), insert(12)])).toEqual([['i12', 12, 17], ['i10', 10, 15]]);
  });
  it('részletnél a kezdete a részlet elé is eshet, így a bevágott videó a jó helyről folytatódik', () => {
    expect(sliceRange(placeInserts([insert(10), insert(30)], clips), 12, 28).map(({ from, to }) => [from, to])).toEqual([[-2, 3]]);
  });
});

describe('bevágott képek mérete', () => {
  it('teljes képen kitölt, sarokban aránytartó és a képen belül marad', () => {
    expect(insertBox('full', { width: 400, height: 300 }, 1920, 1080)).toEqual({ x: 0, y: 0, width: 1920, height: 1080 });
    for (const [w, h] of [[1920, 1080], [1080, 1920], [1280, 720]]) {
      for (const [iw, ih] of [[1920, 1080], [1080, 1920], [500, 500]]) {
        for (const place of ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const) {
          const box = insertBox(place, { width: iw, height: ih }, w, h);
          expect(box.width / box.height).toBeCloseTo(iw / ih, 1);
          expect([box.x, box.y, box.width, box.height].every((v) => v % 2 === 0 && v > 0)).toBe(true);
          expect(box.x + box.width).toBeLessThan(w);
          expect(box.y + box.height).toBeLessThan(h);
          expect(box.x < w / 2).toBe(place.endsWith('left'));
        }
      }
    }
    expect(insertBox('bottom-right', { width: 16, height: 9 }, 1080, 1920).y).toBeLessThan(1920 * 0.73); // a Shorts gombjai fölött
  });
});
