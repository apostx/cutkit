import { describe, expect, it } from 'vitest';
import { IDENTITY, applyGrade, combineGrades, gradeOf, inverseGrade, matchTone, measureTone } from '../src/model/grade';
import { coverBox, sliderAt, splitCells } from '../src/model/split';
import { measureGrain } from '../src/picture/grain';

/** Változatos színű kép, minden képpontja a `change` szerint torzítva. */
const picture = (change: (c: number[]) => number[] = (c) => c) => Uint8ClampedArray.from({ length: 64 * 36 * 4 }, (_, i) => {
  const p = i >> 2;
  const c = [0.15 + 0.6 * ((p % 64) / 64), 0.2 + 0.5 * (((p * 7) % 101) / 101), 0.25 + 0.45 * (Math.floor(p / 64) / 36)];
  return i % 4 === 3 ? 255 : Math.round(Math.min(1, Math.max(0, change(c)[i % 4])) * 255);
});
const apart = (a: Uint8ClampedArray, b: Uint8ClampedArray, m = IDENTITY) => {
  let sum = 0;
  for (let i = 0; i < a.length; i += 4) applyGrade(m, [a[i], a[i + 1], a[i + 2]].map((v) => v / 255)).forEach((v, k) => { sum += Math.abs(v - b[i + k] / 255); });
  return sum / (a.length * 0.75);
};

describe('összeszínezés', () => {
  const model = measureTone([picture()])!;
  it('a melegebb, a sötétebb és a fakó képet is közel viszi a mintához', () => {
    for (const change of [(c: number[]) => [c[0] * 1.15, c[1], c[2] * 0.8], (c: number[]) => c.map((v) => v * 0.75), (c: number[]) => c.map((v) => 0.5 + (v - 0.5) * 0.8)]) {
      const bad = picture(change);
      const before = apart(bad, picture());
      expect(apart(bad, picture(), matchTone(measureTone([bad])!, model))).toBeLessThan(before * 0.35);
    }
  });
  it('ugyanahhoz igazítva nem változtat, félig igazítva félúton áll meg', () => {
    matchTone(model, model).forEach((v, i) => expect(v).toBeCloseTo(IDENTITY[i], 5));
    const other = measureTone([picture((c) => c.map((v) => v * 0.8))])!;
    const [full, half] = [matchTone(other, model), matchTone(other, model, 0.5)];
    half.forEach((v, i) => expect(v).toBeCloseTo((full[i] + IDENTITY[i]) / 2, 6));
  });
  it('a visszafordítás és az egymás utáni alkalmazás pontos', () => {
    const m = [1.1, -0.05, 0, 0.02, 0.03, 0.9, 0.04, -0.01, 0, 0.1, 1.2, 0.05];
    combineGrades(inverseGrade(m), m).forEach((v, i) => expect(v).toBeCloseTo(IDENTITY[i], 6));
  });
  it('fekete kép nem mérhető; a másolat az eredetije javítását örökli', () => {
    expect(measureTone([new Uint8ClampedArray(4000)])).toBeNull();
    expect(gradeOf({ a: [1] }, { id: 'x', origin: { id: 'a' } })).toEqual([1]);
    expect(gradeOf({ a: [1] }, { id: 'x', turned: { from: 'a' } })).toEqual([1]);
    expect(gradeOf({ a: [1] }, { id: 'x' })).toBeUndefined();
  });
});

describe('osztott képernyő', () => {
  it('a képek kitöltik a helyüket, átfedés nélkül', () => {
    for (const [layout, count] of [['side', 2], ['stack', 2], ['three', 3], ['four', 4]] as const) {
      const cells = splitCells(layout, 1920, 1080);
      expect(cells.length).toBe(count);
      const area = cells.reduce((sum, c) => sum + c.width * c.height, 0) / (1920 * 1080);
      expect(area).toBeGreaterThan(0.97);
      expect(area).toBeLessThan(1);
      for (const c of cells) expect([c.x + c.width <= 1920, c.y + c.height <= 1080]).toEqual([true, true]);
    }
    expect(splitCells('three', 1080, 1920)[0].width).toBe(1080); // álló képen a saját videó felül van
  });
  it('a kép közepe látszik, torzítás nélkül', () => {
    expect(coverBox({ width: 1920, height: 1080 }, { width: 960, height: 1080 })).toEqual({ x: 480, y: 0, width: 960, height: 1080 });
  });
  it('a csúszka végigmegy és visszatér', () => {
    expect(sliderAt(0, 6)).toBeCloseTo(0.9);
    expect(sliderAt(3, 6)).toBeCloseTo(0.1);
    expect(sliderAt(6, 6)).toBeCloseTo(0.9);
    expect(sliderAt(1.6, 6)).toBeGreaterThan(sliderAt(1.8, 6));
  });
});

describe('szemcse mérése', () => {
  it('a hozzáadott zaj erősségét adja, a sima színátmenet nem zavarja', () => {
    let seed = 1;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const normal = () => Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
    for (const sigma of [0.01, 0.04]) {
      const rgba = new Uint8ClampedArray(240 * 136 * 4);
      for (let i = 0; i < 240 * 136; i++) rgba.fill(Math.round((0.3 + 0.3 * ((i % 240) / 240) + sigma * normal()) * 255), 4 * i, 4 * i + 3);
      expect(measureGrain(rgba, 240, 136)).toBeGreaterThan(sigma * 0.8);
      expect(measureGrain(rgba, 240, 136)).toBeLessThan(sigma * 1.25);
    }
  });
});
