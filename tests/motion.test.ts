import { describe, expect, it } from 'vitest';
import { focusAtTime, focusView, placeFocuses } from '../src/model/focus';
import { PLAIN_FRAME, canWiden, frameSize, hasOddClip } from '../src/model/frame';
import { titleMotion } from '../src/model/titles';
import type { Clip, Source } from '../src/model/types';
import { behindView } from '../src/model/view';
import { WARPS, warpSpeed, warpTime } from '../src/model/warp';
import { containBox, hasBars } from '../src/picture/fill';

const clip = (from: number, to: number, more: Partial<Clip> = {}): Clip => ({ id: `${from}`, sourceId: 'a', in: from, out: to, muted: false, ...more });

describe('ráközelítés egy részletre', () => {
  const clips = [clip(0, 20)];
  const placed = placeFocuses([focusAtTime(clips, 5, { length: 4, x: 0.8, y: 0.3, zoom: 2 })!], clips);
  it('a végén és az elején a teljes kép látszik, közben pont a kért rész', () => {
    expect([4.9, 5, 9].map((t) => focusView(placed, t))).toEqual([undefined, undefined, undefined]);
    const view = focusView(placed, 7)!;
    expect(view.zoom).toBeCloseTo(2);
    // A kép közepén a kért pont áll, illetve ami a szélen még elérhető.
    expect(behindView(view, 0.5, 0.5, 1600, 900)).toMatchObject({ x: expect.closeTo(0.75, 5), y: expect.closeTo(0.3, 5) });
  });
  it('lágyan mozdul: kockáról kockára alig változik, és sosem ugrik', () => {
    let last = 1;
    let most = 0;
    for (let t = 5; t < 9; t += 1 / 30) {
      const zoom = focusView(placed, t)?.zoom ?? 1;
      most = Math.max(most, Math.abs(zoom - last));
      last = zoom;
    }
    expect(most).toBeLessThan(0.11);
  });
  it('a jelenettel együtt mozog, és a következő leváltja az előzőt', () => {
    const two = [focusAtTime(clips, 5, { length: 10, x: 0.5, y: 0.5, zoom: 2 })!, focusAtTime(clips, 8, { length: 3, x: 0.2, y: 0.5, zoom: 3 })!];
    expect(placeFocuses(two, [clip(4, 20)]).map(({ from, to }) => [from, to])).toEqual([[1, 4], [4, 7]]);
  });
});

describe('fokozatos tempó', () => {
  for (const { id } of WARPS) {
    it(`${id}: az idő végig előre megy, a darab elején és végén rendes vagy négyszeres a tempó`, () => {
      const { at, total } = warpTime(id, 10);
      const times = Array.from({ length: 101 }, (_, i) => at(i / 10));
      times.slice(1).forEach((t, i) => expect(t).toBeGreaterThan(times[i]));
      expect(times[0]).toBe(0);
      expect(times[100]).toBeCloseTo(total);
      for (const edge of [0, 1]) expect([1, 4].some((s) => Math.abs(warpSpeed(id, edge) - s) < 1e-6)).toBe(true);
    });
  }
  it('a hossz a tempóhoz illik', () => {
    const totals = Object.fromEntries(WARPS.map(({ id }) => [id, warpTime(id, 10).total]));
    expect(totals.up).toBeCloseTo(totals.down, 5);
    expect(totals.up).toBeGreaterThan(2.5);
    expect(totals.up).toBeLessThan(10);
    expect(totals['slow-middle']).toBeGreaterThan(17);
    expect(totals['fast-middle']).toBeLessThan(6);
  });
});

describe('a kép alakja', () => {
  const source = (id: string, width: number, height: number) => ({ id, width, height } as Source);
  const wide = { ...PLAIN_FRAME, shape: 'wide' as const };
  it('álló és négyzetes videóból fekvő lesz, a fekvő marad', () => {
    expect(frameSize({ width: 1080, height: 1920 }, wide)).toEqual({ width: 1920, height: 1080 });
    expect(frameSize({ width: 1440, height: 1080 }, wide)).toEqual({ width: 1920, height: 1080 });
    expect(frameSize({ width: 3840, height: 2160 }, wide)).toEqual({ width: 3840, height: 2160 });
    expect(frameSize({ width: 1080, height: 1920 }, PLAIN_FRAME)).toEqual({ width: 1080, height: 1920 });
    expect([canWiden({ width: 1920, height: 1080 }), canWiden({ width: 1080, height: 1080 })]).toEqual([false, true]);
  });
  it('tudja, lesz-e valahol sáv', () => {
    const sources = new Map([source('a', 1920, 1080), source('b', 1080, 1920), source('c', 1280, 720)].map((s) => [s.id, s]));
    expect(hasOddClip([clip(0, 9), clip(0, 2, { sourceId: 'c' })], sources, PLAIN_FRAME)).toBe(false);
    expect(hasOddClip([clip(0, 9), clip(0, 2, { sourceId: 'b' })], sources, PLAIN_FRAME)).toBe(true);
    expect(hasOddClip([clip(0, 9, { sourceId: 'b' })], sources, PLAIN_FRAME)).toBe(false);
    expect(hasOddClip([clip(0, 9, { sourceId: 'b' })], sources, wide)).toBe(true);
  });
  it('a beillesztett kép nem torzul, és középen áll', () => {
    expect(containBox(9 / 16, 1600, 900)).toEqual({ x: 546.875, y: 0, width: 506.25, height: 900 });
    expect(containBox(2, 100, 100)).toEqual({ x: 0, y: 25, width: 100, height: 50 });
    expect([hasBars(16 / 9, 1920, 1080), hasBars(4 / 3, 1920, 1080)]).toEqual([false, true]);
  });
});

it('a gombok állapotai hézag nélkül váltanak: csak a legelső úszik be, és csak az utolsó ki', () => {
  const range = { from: 10, to: 12 };
  const alpha = (still: Parameters<typeof titleMotion>[0]['still'], time: number) => titleMotion({ ...range, still }, time)?.alpha ?? 0;
  expect([alpha('in', 10.05) < 0.2, alpha('in', 11.99)]).toEqual([true, 1]);
  expect([alpha('out', 10), alpha('out', 11.98) < 0.2]).toEqual([1, true]);
  expect([alpha(true, 10), alpha(true, 11.99)]).toEqual([1, 1]);
});
