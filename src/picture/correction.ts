/** Egy képkocka javítása. Az alapértékek nem változtatnak semmin. */
export interface Correction {
  /** Fehéregyensúly: szorzó a három színcsatornára. */
  gain: [red: number, green: number, blue: number];
  /** Ami eddig a legsötétebb és legvilágosabb volt, az lesz a fekete és a fehér. */
  black: number;
  white: number;
  /** 1 alatt világosít, felette sötétít; a feketét és a fehéret nem mozdítja. */
  gamma: number;
  /** 0–1: mennyire erős az S-görbe. */
  contrast: number;
  saturation: number;
}

export const NEUTRAL: Correction = { gain: [1, 1, 1], black: 0, white: 1, gamma: 1, contrast: 0, saturation: 1 };

const clamp = (x: number, low: number, high: number) => Math.min(high, Math.max(low, x));
const LUMA = [0.2126, 0.7152, 0.0722];

/** Ugyanaz a számítás, mint a shaderben (renderer.ts): a teszteknek és az elemzésnek. */
export function applyCorrection(rgb: readonly number[], c: Correction): number[] {
  const toned = rgb.map((x, i) => {
    const level = clamp((x * c.gain[i] - c.black) / (c.white - c.black), 0, 1) ** c.gamma;
    return level + (level * level * (3 - 2 * level) - level) * c.contrast;
  });
  const luma = toned.reduce((sum, x, i) => sum + x * LUMA[i], 0);
  const chroma = Math.max(...toned) - Math.min(...toned);
  const amount = 1 + (c.saturation - 1) * (1 - chroma);
  return toned.map((x) => clamp(luma + (x - luma) * amount, 0, 1));
}

/**
 * Megnéz egy kicsinyített képkockát, és javaslatot tesz a javításra. Szándékosan visszafogott: nem a
 * tankönyvi képet keresi, csak közelebb viszi hozzá, így az esti jelenet este marad.
 * Null, ha a kockából nem lehet következtetni (fekete vagy fehér átmenet).
 */
export function suggest(pixels: Uint8ClampedArray, width: number, height: number): Correction | null {
  const at = (x: number, y: number) => (y * width + x) * 4;
  const luma = (i: number) => (pixels[i] * LUMA[0] + pixels[i + 1] * LUMA[1] + pixels[i + 2] * LUMA[2]) / 255;

  // A fekete sávok (pl. álló videó fekvő keretben) nem tartoznak a képhez.
  const span = (length: number, other: number, index: (a: number, b: number) => number) => {
    const visible = (a: number) => {
      for (let b = 0; b < other; b++) if (luma(index(a, b)) > 0.04) return true;
      return false;
    };
    let from = 0;
    let to = length;
    while (from < to && !visible(from)) from++;
    while (to > from && !visible(to - 1)) to--;
    return [from, to];
  };
  const [left, right] = span(width, height, (x, y) => at(x, y));
  const [top, bottom] = span(height, width, (y, x) => at(x, y));
  if ((right - left) * (bottom - top) < width * height * 0.05) return null;

  // Fehéregyensúly két jelből. Az egyik a közel szürke felületek átlaga; a másik a legvilágosabb, de nem
  // kiégett részeké (fehér fal, papír, ing), mert erős lámpafénynél a szürkék már nem látszanak szürkének.
  let count = 0;
  const bright = new Uint32Array(256);
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      bright[Math.min(255, Math.round(luma(at(x, y)) * 255))]++;
      count++;
    }
  }
  let edge = 255;
  for (let above = 0; edge > 0 && above < count * 0.08; edge--) above += bright[edge];

  const grey = [0, 0, 0, 0];
  const white = [0, 0, 0, 0];
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const i = at(x, y);
      const high = Math.max(pixels[i], pixels[i + 1], pixels[i + 2]);
      const tint = (high - Math.min(pixels[i], pixels[i + 1], pixels[i + 2])) / (high + 1);
      if (high > 250 || high < 40) continue;
      for (const [list, fits] of [[grey, tint < 0.3], [white, tint < 0.5 && luma(i) * 255 > edge]] as const) {
        if (!fits) continue;
        for (let ch = 0; ch < 3; ch++) list[ch] += pixels[i + ch];
        list[3]++;
      }
    }
  }
  const votes = [
    { sums: grey, weight: Math.min(1, grey[3] / count / 0.25) },
    { sums: white, weight: 0.8 * Math.min(1, white[3] / count / 0.03) },
  ].filter(({ sums, weight }) => sums[3] > 0 && weight > 0.2);
  let gain: Correction['gain'] = [1, 1, 1];
  if (votes.length > 0) {
    const total = votes.reduce((sum, { weight }) => sum + weight, 0);
    const strength = 0.6 * Math.min(1, total);
    const raw = [0, 1, 2].map((ch) => {
      const wanted = votes.reduce((sum, { sums, weight }) => sum + weight * Math.log((sums[0] + sums[1] + sums[2]) / 3 / sums[ch]), 0) / total;
      return clamp(Math.exp(wanted * strength), 0.84, 1.22);
    });
    const level = raw[0] * LUMA[0] + raw[1] * LUMA[1] + raw[2] * LUMA[2];
    gain = [raw[0] / level, raw[1] / level, raw[2] / level];
  }

  const histogram = new Uint32Array(256);
  let chroma = 0;
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const i = at(x, y);
      const rgb = [pixels[i] * gain[0], pixels[i + 1] * gain[1], pixels[i + 2] * gain[2]];
      histogram[Math.min(255, Math.round(rgb[0] * LUMA[0] + rgb[1] * LUMA[1] + rgb[2] * LUMA[2]))]++;
      chroma += (Math.max(...rgb) - Math.min(...rgb)) / 255;
    }
  }
  chroma /= count;
  const percentile = (part: number) => {
    let left = part * count;
    for (let v = 0; v < 256; v++) if ((left -= histogram[v]) < 0) return v / 255;
    return 1;
  };
  const darkest = percentile(0.005);
  const lightest = percentile(0.995);
  if (lightest < 0.1 || darkest > 0.85) return null;

  const black = 0.8 * Math.min(darkest, 0.15);
  const top99 = 1 - 0.7 * Math.min(1 - lightest, 0.35);
  const stretch = (v: number) => clamp((v - black) / (top99 - black), 0.02, 0.98);
  const middle = stretch(percentile(0.5));
  const gamma = clamp((Math.log(0.42) / Math.log(middle)) ** 0.5, 0.72, 1.1);
  const spread = stretch(percentile(0.9)) ** gamma - stretch(percentile(0.1)) ** gamma;
  return {
    gain, black, white: top99, gamma,
    contrast: clamp((0.55 - spread) * 0.8, 0, 0.25),
    // A fekete-fehér videó maradjon az.
    saturation: chroma < 0.02 ? 1 : 1 + clamp((0.24 - chroma) * 1.1, 0, 0.2),
  };
}

const NUMBERS = ['black', 'white', 'gamma', 'contrast', 'saturation'] as const;

/** Súlyozott átlag. Üres listánál nem változtat. */
export function blend(items: readonly { correction: Correction; weight: number }[]): Correction {
  const total = items.reduce((sum, { weight }) => sum + weight, 0);
  if (total <= 0) return NEUTRAL;
  const mean = (read: (c: Correction) => number) => items.reduce((sum, { correction, weight }) => sum + read(correction) * weight, 0) / total;
  const result: Correction = { ...NEUTRAL, gain: [mean((c) => c.gain[0]), mean((c) => c.gain[1]), mean((c) => c.gain[2])] };
  for (const key of NUMBERS) result[key] = mean((c) => c[key]);
  return result;
}

/** Mennyit változtat a képen: egy szürke és két színes próbafolt legnagyobb eltérése, 0–1. */
export const impact = (c: Correction) => Math.max(...[[0.2, 0.2, 0.2], [0.5, 0.5, 0.5], [0.8, 0.8, 0.8], [0.6, 0.45, 0.35]]
  .flatMap((rgb) => applyCorrection(rgb, c).map((x, i) => Math.abs(x - rgb[i]))));
