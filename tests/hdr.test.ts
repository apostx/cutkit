import { expect, test } from 'vitest';
import type { Source } from '../src/model/types';
import { brightness, correctingCurve, fixPixels, wantedTone } from '../src/picture/hdr';
import { withoutNames } from '../src/project/report';

test('a HDR fehérje a szabvány szerinti kódértéken van', () => {
  // BT.2408: a hagyományos fehér (203 nit) PQ-ban 58%, HLG-ben 75%.
  expect(brightness(0.58, 'pq')).toBeCloseTo(1, 1);
  expect(brightness(0.75, 'hlg')).toBeCloseTo(1, 1);
  expect(brightness(0, 'pq')).toBe(0);
  expect(brightness(1, 'hlg')).toBeCloseTo(1000 / 203, 2);
});

test('a középtónus változatlan, a csúcsfény lágyan simul a fehérbe', () => {
  // A hagyományos kép közepe (128) fényben kb. 0,216.
  expect(255 * wantedTone(0.216)).toBeCloseTo(128, 0);
  expect(wantedTone(1000 / 203)).toBeCloseTo(1, 3);
  const steps = Array.from({ length: 50 }, (_, i) => wantedTone(i / 10));
  steps.slice(1).forEach((v, i) => expect(v).toBeGreaterThanOrEqual(steps[i]));
});

test('bármilyen átalakítás után ugyanaz a kép jön ki', () => {
  const codes = Array.from({ length: 256 }, (_, i) => i / 255);
  // Két képzelt böngésző: az egyik sötét képet ad, a másik elvágja a csúcsfényt.
  const dark = codes.map((c) => Math.round(255 * c ** 1.6));
  const cut = codes.map((c) => Math.min(255, Math.round(330 * c)));
  for (const seen of [dark, cut]) {
    const curve = correctingCurve(seen, 'hlg');
    for (const i of [90, 130, 170]) expect(curve[seen[i]]).toBeCloseTo(wantedTone(brightness(i / 255, 'hlg')), 1);
    curve.slice(1).forEach((v, i) => expect(v).toBeGreaterThanOrEqual(curve[i] - 1e-9));
  }
  const pixels = new Uint8ClampedArray([dark[150], dark[150], dark[150], 77]);
  fixPixels(pixels, { curve: correctingCurve(dark, 'hlg'), look: null as never });
  expect(pixels[0]).toBeGreaterThan(dark[150]);
  expect(pixels[3]).toBe(77);
  fixPixels(pixels, null);
  expect(pixels[3]).toBe(77);
});

test('a hibajelentésben nincsenek fájlnevek', () => {
  const source = (name: string) => ({ name: name.replace(/\.\w+$/, ''), file: { name } }) as Source;
  const text = withoutNames('mentés: Kata szülinap.mp4 nem olvasható, Kata szülinap 2 sem', [source('Kata szülinap.mp4'), source('Kata szülinap 2.mov')]);
  expect(text).toBe('mentés: 1. felvétel nem olvasható, 2. felvétel sem');
});
