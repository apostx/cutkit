import { describe, expect, it } from 'vitest';
import { applyLook, gradedLook, lookOf, lutOf, registerLut } from '../src/model/looks';
import { applyCube, cubeOf, gistOf, parseCube } from '../src/model/lut';

const grid = (n: number) => Array.from({ length: n ** 3 }, (_, i) => [i % n, Math.floor(i / n) % n, Math.floor(i / n / n)].map((k) => k / (n - 1)));
const cubeText = (n: number, f: (rgb: number[]) => number[], head = '') => `${head}LUT_3D_SIZE ${n}\n${grid(n).map((rgb) => f(rgb).map((v) => v.toFixed(6)).join(' ')).join('\n')}\n`;
const clamp = (v: number) => Math.min(1, Math.max(0, v));
/** Egy jellemző filmes stílus: S-görbe, kékeszöld árnyék, narancs fény, kicsit élénkebb színek. */
const film = (rgb: number[]) => {
  const l = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  return rgb.map((v, c) => {
    const vivid = l + (v - l) * 1.15;
    const s = clamp(vivid) ** 2 * (3 - 2 * clamp(vivid)) * 0.5 + clamp(vivid) * 0.5;
    return clamp(s + [-0.05, 0.01, 0.06][c] * (1 - l) + [0.07, 0.01, -0.06][c] * l);
  });
};

describe('saját színfájl', () => {
  it('a kocka pontjai között átmenettel számol, a pirossal leggyorsabban haladva', () => {
    const swap = cubeOf(parseCube(cubeText(5, ([r, g, b]) => [b, r, g], 'TITLE "Csere"\n# megjegyzés\n'), 'a', 'fájlnév'));
    applyCube(swap, [0.1, 0.55, 0.9]).forEach((v, i) => expect(v).toBeCloseTo([0.9, 0.1, 0.55][i], 2));
  });
  it('a nevét a fájlból veszi, különben a fájlnevet kapja', () => {
    expect(parseCube(cubeText(2, (c) => c, 'TITLE "Meleg este"\n'), 'a', 'x').name).toBe('Meleg este');
    expect(parseCube(cubeText(2, (c) => c), 'a', 'este').name).toBe('este');
  });
  it('a nagy kockát ritkítja, az egydimenziósat és az eltérő tartományt is ismeri', () => {
    const big = parseCube(cubeText(65, film), 'a', 'x');
    expect(big.size).toBe(33);
    applyCube(cubeOf(big), [0.3, 0.5, 0.7]).forEach((v, i) => expect(v).toBeCloseTo(film([0.3, 0.5, 0.7])[i], 1));
    const flat = cubeOf(parseCube('LUT_1D_SIZE 3\n0 0 0\n0.8 0.5 0.2\n1 1 1', 'a', 'x'));
    applyCube(flat, [0.5, 0.5, 0.5]).forEach((v, i) => expect(v).toBeCloseTo([0.8, 0.5, 0.2][i], 2));
    const wide = cubeOf(parseCube(`DOMAIN_MIN -1 -1 -1\nDOMAIN_MAX 1 1 1\n${cubeText(3, (c) => c)}`, 'a', 'x'));
    applyCube(wide, [0, 0.5, 1]).forEach((v, i) => expect(v).toBeCloseTo([0.5, 0.75, 1][i], 2));
  });
  it('a hibás fájlra érthetően szól', () => {
    for (const bad of ['', 'nem színfájl', 'LUT_3D_SIZE 3\n0 0 0\n1 1 1', 'LUT_3D_SIZE 900\n0 0 0', cubeText(2, () => [NaN, 0, 0])]) expect(() => parseCube(bad, 'a', 'x')).toThrow('Ez nem olvasható színfájl.');
  });
  it('a lejátszó közelítése egy jellemző stílusnál alig tér el a pontostól', () => {
    const cube = cubeOf(parseCube(cubeText(33, film), 'a', 'x'));
    const { curves, matrix } = gistOf(cube);
    const bend = (c: number, v: number) => {
      const at = Math.min(15, Math.floor(v * 16));
      return curves[c][at] * (1 - v * 16 + at) + curves[c][at + 1] * (v * 16 - at);
    };
    const errors = grid(7).map((rgb) => {
      const near = applyLook({ id: '', name: '', matrix }, rgb.map((v, c) => bend(c, v)));
      const exact = applyCube(cube, rgb);
      return Math.max(...near.map((v, i) => Math.abs(v - exact[i])));
    });
    expect(errors.reduce((a, b) => a + b, 0) / errors.length).toBeLessThan(0.03);
  });
  it('regisztrálás után stílusként használható, összeszínezéssel együtt is', () => {
    const lut = parseCube(cubeText(3, (c) => c.map((v) => 1 - v)), 'lut-1', 'negatív');
    expect(lookOf('lut-1')).toBeNull();
    registerLut(lut);
    expect(lookOf('lut-1')).toMatchObject({ name: 'negatív' });
    expect(lutOf('lut-1')).toBe(lut);
    expect(lutOf('warm')).toBeUndefined();
    const both = gradedLook(lookOf('lut-1'), [0.5, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0])!;
    expect([both.matrix[0], both.cube?.size]).toEqual([0.5, 3]);
  });
});
