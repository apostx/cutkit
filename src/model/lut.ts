import { IDENTITY, type Matrix34 } from './grade';

/** Betöltött színfájl (LUT): egy kocka, aminek minden pontja megmondja, milyen szín legyen egy adott színből. */
export interface Lut {
  id: string;
  name: string;
  /** Ennyi pont egy él mentén. */
  size: number;
  /** A kimenő színek 8 biten, a pirossal leggyorsabban haladva, base64-ben: így a projektfájlba is belefér. */
  data: string;
}

export interface Cube {
  size: number;
  data: Uint8Array<ArrayBuffer>;
}

/** Ennél sűrűbb kocka már nem ad látható különbséget, de sok helyet foglal. */
const LARGEST = 33;
const clamp = (x: number) => Math.min(1, Math.max(0, x));

const toBase64 = (bytes: Uint8Array) => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
};
export const cubeOf = ({ size, data }: Lut): Cube => ({ size, data: Uint8Array.from(atob(data), (c) => c.charCodeAt(0)) });

/** Egy szín a kockán át, a nyolc szomszédos pont között átmenettel; minden 0–1. */
export function sampleCube(at: (r: number, g: number, b: number, channel: number) => number, size: number, [r, g, b]: readonly number[]): number[] {
  const spots = [r, g, b].map((v) => {
    const place = clamp(v) * (size - 1);
    const low = Math.min(size - 2, Math.floor(place));
    return [low, place - low] as const;
  });
  return [0, 1, 2].map((channel) => {
    let sum = 0;
    for (let corner = 0; corner < 8; corner++) {
      const on = [corner & 1, (corner >> 1) & 1, corner >> 2];
      const weight = on.reduce((w, k, i) => w * (k ? spots[i][1] : 1 - spots[i][1]), 1);
      if (weight > 0) sum += weight * at(spots[0][0] + on[0], spots[1][0] + on[1], spots[2][0] + on[2], channel);
    }
    return sum;
  });
}
export const applyCube = ({ size, data }: Cube, rgb: readonly number[]) => sampleCube((r, g, b, c) => data[3 * (r + size * (g + size * b)) + c] / 255, size, rgb);

/** A .cube szövegfájl beolvasása. Az egy- és a háromdimenziós változatot is ismeri. */
export function parseCube(text: string, id: string, fallback: string): Lut {
  let [flat, solid] = [0, 0];
  let name = '';
  const [low, high] = [[0, 0, 0], [1, 1, 1]];
  const values: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const [word, ...rest] = line.split(/\s+/);
    if (word === 'TITLE') name = line.slice(5).trim().replace(/^"|"$/g, '');
    else if (word === 'LUT_1D_SIZE') flat = Number(rest[0]);
    else if (word === 'LUT_3D_SIZE') solid = Number(rest[0]);
    else if (word === 'DOMAIN_MIN') rest.slice(0, 3).forEach((v, i) => { low[i] = Number(v); });
    else if (word === 'DOMAIN_MAX') rest.slice(0, 3).forEach((v, i) => { high[i] = Number(v); });
    else if (/^[-+.\d]/.test(word)) values.push(Number(word), Number(rest[0]), Number(rest[1]));
  }
  const count = solid ? solid ** 3 : flat;
  const wrong = new Error('Ez nem olvasható színfájl. A .cube kiterjesztésű fájlokat ismerem.');
  if (!count || (solid && (solid < 2 || solid > 129)) || flat > 65536 || values.length < count * 3 || values.slice(0, count * 3).some((v) => !Number.isFinite(v))) throw wrong;
  if (high.some((v, i) => !(v > low[i]))) throw wrong;

  const size = solid ? Math.min(LARGEST, solid) : LARGEST;
  const data = new Uint8Array(3 * size ** 3);
  const look = (rgb: readonly number[]): number[] => {
    const inside = rgb.map((v, i) => clamp((v - low[i]) / (high[i] - low[i])));
    if (solid) return sampleCube((r, g, b, c) => values[3 * (r + solid * (g + solid * b)) + c], solid, inside);
    return inside.map((v, c) => {
      const place = v * (flat - 1);
      const at = Math.min(flat - 2, Math.floor(place));
      return flat < 2 ? values[c] : values[3 * at + c] * (1 - place + at) + values[3 * (at + 1) + c] * (place - at);
    });
  };
  let i = 0;
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) for (const v of look([r, g, b].map((k) => k / (size - 1)))) data[i++] = Math.round(clamp(v) * 255);
  return { id, name: (name || fallback).slice(0, 40), size, data: toBase64(data) };
}

/** Görbe csatornánként, utána egy mátrix: ennyit tud a böngésző szűrője a videón. */
export interface Gist {
  curves: number[][];
  matrix: Matrix34;
}

/** Egyenletrendszer megoldása (Gauss). */
function solve(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let k = 0; k < n; k++) {
    const best = m.slice(k).reduce((top, row, i) => (Math.abs(row[k]) > Math.abs(m[top][k]) ? k + i : top), k);
    if (Math.abs(m[best][k]) < 1e-9) return null;
    [m[k], m[best]] = [m[best], m[k]];
    for (let i = 0; i < n; i++) if (i !== k) {
      const f = m[i][k] / m[k][k];
      for (let j = k; j <= n; j++) m[i][j] -= f * m[k][j];
    }
  }
  return m.map((row, i) => row[n] / row[i]);
}

const CURVE = 17;
/**
 * A színfájl közelítése a lejátszóhoz: a szürkék útja görbeként, a többi színre a legjobban illeszkedő mátrix.
 * A mentés a pontos kockával számol.
 */
export function gistOf(cube: Cube): Gist {
  const grey = Array.from({ length: CURVE }, (_, i) => applyCube(cube, Array(3).fill(i / (CURVE - 1))));
  const curves = [0, 1, 2].map((c) => grey.map((rgb) => rgb[c]));
  const bend = (c: number, v: number) => {
    const at = Math.min(CURVE - 2, Math.floor(v * (CURVE - 1)));
    const part = v * (CURVE - 1) - at;
    return curves[c][at] * (1 - part) + curves[c][at + 1] * part;
  };
  const normal = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  const wanted = [0, 1, 2].map(() => [0, 0, 0, 0]);
  const N = 9;
  for (let i = 0; i < N ** 3; i++) {
    const rgb = [i % N, Math.floor(i / N) % N, Math.floor(i / N / N)].map((v) => v / (N - 1));
    const out = applyCube(cube, rgb);
    const x = [...rgb.map((v, c) => bend(c, v)), 1];
    // A bőr, a falak, az ég inkább halvány színek: ezeknél számítson jobban az egyezés.
    const weight = 1 / (0.1 + Math.max(...rgb) - Math.min(...rgb));
    for (let a = 0; a < 4; a++) {
      for (let b = 0; b < 4; b++) normal[a][b] += weight * x[a] * x[b];
      for (let c = 0; c < 3; c++) wanted[c][a] += weight * x[a] * out[c];
    }
  }
  const rows = wanted.map((b) => solve(normal, b));
  return { curves, matrix: rows.every((r) => r !== null) ? rows.flat() as number[] : IDENTITY };
}
