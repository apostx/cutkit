import { describe, expect, it } from 'vitest';
import { placeSound } from '../src/audio/pcm';
import { repeats } from '../src/export/retime';
import { cropWindow, shortSize } from '../src/model/shorts';
import { clipLength, freeze, gainOf, isMuted, locate, removeRanges, setFreeze, setGain, split, toSegments, totalDuration } from '../src/model/timeline';
import { LOOKS, applyLook } from '../src/model/looks';
import type { Clip, Source } from '../src/model/types';
import { MOST_TILT, WHOLE_VIEW, behindView, combine, isWhole, throughView, viewMatrix } from '../src/model/view';

const clip = (from: number, to: number, more: Partial<Clip> = {}): Clip => ({ id: `${from}`, sourceId: 'a', in: from, out: to, muted: false, ...more });

describe('kimerevítés', () => {
  it('a lejátszófejnél áll meg, és onnan megy tovább', () => {
    const clips = freeze([clip(0, 10)], 4, 3);
    expect(clips.map((c) => [c.in, c.out, clipLength(c)].map((v) => +v.toFixed(3)))).toEqual([[0, 4, 4], [4, 4.004, 3], [4, 10, 6]]);
    expect(totalDuration(clips)).toBeCloseTo(13);
    expect(isMuted(clips[1])).toBe(true);
    expect(locate(clips, 5.5)).toMatchObject({ index: 1 });
    expect(locate(clips, 8)!.sourceTime).toBeCloseTo(5);
    expect(clipLength(setFreeze(clips, 1, 5)[1])).toBeCloseTo(5);
    expect(toSegments(clips)).toHaveLength(3);
  });
  it('a darab szélén sem jön létre morzsa', () => {
    expect(freeze([clip(0, 10)], 0, 2).map((c) => !!c.freeze)).toEqual([true, false]);
    expect(freeze([clip(0, 10)], 10, 2).map((c) => !!c.freeze)).toEqual([false, true]);
  });
  it('a kocka folyamatosan ismétlődik', () => {
    const list = repeats({ offset: 1, duration: 2 });
    expect(list).toHaveLength(60);
    expect(list[59].offset + list[59].duration).toBeCloseTo(3);
  });
});

describe('hangerő darabonként', () => {
  it('vágás után is megmarad, és az eltérő hangerejű darabok nem olvadnak össze', () => {
    const clips = setGain(split([clip(0, 10)], 5), 1, 0.5);
    expect(clips.map(gainOf)).toEqual([1, 0.5]);
    expect(toSegments(clips).map((s) => s.gain)).toEqual([undefined, 0.5]);
    expect(removeRanges(clips, [{ from: 6, to: 7 }]).map(gainOf)).toEqual([1, 0.5, 0.5]);
    expect(toSegments(setGain(clips, null, 1))).toHaveLength(1);
    expect(setGain([clip(0, 1, { fixed: 'intro' }), clip(1, 2)], null, 2).map(gainOf)).toEqual([1, 2]);
  });
  it('a hang helyén is ott van', () => {
    expect(placeSound([clip(0, 1, { gain: 2 }), clip(1, 2), clip(2, 3, { gain: 0 })]).map((s) => s.gain)).toEqual([2, undefined, 0]);
  });
});

it('a kivágott kép arányai: 9:16, 4:5 és négyzet', () => {
  const source = (width: number, height: number) => ({ width, height }) as Source;
  expect([9 / 16, 4 / 5, 1].map((r) => shortSize(source(1920, 1080), r))).toEqual([{ width: 1080, height: 1920 }, { width: 1080, height: 1350 }, { width: 1080, height: 1080 }]);
  expect(shortSize(source(1280, 720), 4 / 5)).toEqual({ width: 720, height: 900 });
  expect(cropWindow(1920, 1080, 1).width).toBeCloseTo(0.5625);
  expect(cropWindow(1080, 1920, 1)).toEqual({ width: 1, height: 0.5625 });
});

describe('szintezés és körbevágás', () => {
  it('üres sarok sosem marad: a kimenet minden sarka a felvételen belülre esik', () => {
    for (const [width, height] of [[1920, 1080], [1080, 1920], [1000, 1000]]) {
      for (const tilt of [-MOST_TILT, -3, 0, 7.5, MOST_TILT]) {
        for (const [zoom, x, y] of [[1, 0.5, 0.5], [1, 0, 1], [2.5, 0.05, 0.9], [4, 1, 0]]) {
          for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
            const p = behindView({ tilt, zoom, x, y: y + 1e-9 }, u, v, width, height);
            for (const value of [p.x, p.y]) {
              expect(value).toBeGreaterThan(-1e-6);
              expect(value).toBeLessThan(1 + 1e-6);
            }
          }
        }
      }
    }
  });
  it('oda-vissza ugyanaz a pont, és a teljes kép változatlan', () => {
    const view = { tilt: 12, zoom: 1.7, x: 0.4, y: 0.6 };
    const there = throughView(view, 0.45, 0.5, 1920, 1080);
    const back = behindView(view, there.x, there.y, 1920, 1080);
    expect(back.x).toBeCloseTo(0.45);
    expect(back.y).toBeCloseTo(0.5);
    expect(isWhole(WHOLE_VIEW)).toBe(true);
    expect(throughView(undefined, 0.2, 0.3, 16, 9)).toEqual({ x: 0.2, y: 0.3 });
    const m = viewMatrix(WHOLE_VIEW, 1920, 1080);
    expect(combine(m, m)).toMatchObject({ a: 1, d: 1 });
  });
  it('kétszeres közelítésnél a kiválasztott pont középre kerül', () => {
    const p = throughView({ tilt: 0, zoom: 2, x: 0.3, y: 0.7 }, 0.3, 0.7, 1920, 1080);
    expect(p.x).toBeCloseTo(0.5);
    expect(p.y).toBeCloseTo(0.5);
  });
});

it('színstílusok: a szürke nagyjából szürke marad, a fekete-fehér tényleg az', () => {
  for (const look of LOOKS) {
    const grey = applyLook(look, [0.5, 0.5, 0.5]);
    expect(Math.max(...grey) - Math.min(...grey)).toBeLessThan(0.12);
    expect(grey[1]).toBeGreaterThan(0.4);
    expect(grey[1]).toBeLessThan(0.6);
  }
  const [r, g, b] = applyLook(LOOKS.find((l) => l.id === 'mono')!, [0.9, 0.2, 0.1]);
  expect(r).toBeCloseTo(g);
  expect(g).toBeCloseTo(b);
});
