import { describe, expect, it } from 'vitest';
import { NEUTRAL, applyCorrection, blend, impact, suggest, type Correction } from '../src/picture/correction';
import { completeColors, toI420 } from '../src/picture/yuv';

const W = 80;
const H = 45;
/** Tájképszerű jelenet: világos ég, szürke út, zöld és barna foltok, fényes és sötét részletekkel. */
const scene = (x: number, y: number): number[] => {
  const u = x / W;
  const v = y / H;
  if ((x * 7 + y * 13) % 41 === 0) return [0.03, 0.03, 0.03];
  if ((x * 5 + y * 11) % 37 === 0) return [0.96, 0.96, 0.96];
  const grain = 0.06 * Math.sin(x * 2.1) * Math.cos(y * 1.7);
  if (v < 0.35) return [0.62 + grain, 0.74 + grain, 0.9 + grain];
  if (v > 0.75) return [0.45, 0.45, 0.45].map((c) => c + 0.35 * (u - 0.5) + grain);
  return u < 0.5 ? [0.2 + grain, 0.42 + grain, 0.16 + grain] : [0.48 + grain, 0.32 + grain, 0.2 + grain];
};
const image = (change: (rgb: number[], x: number, y: number) => number[] = (c) => c) => {
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out.set([...change(scene(x, y), x, y).map((c) => c * 255), 255], (y * W + x) * 4);
  return out;
};
const look = (pixels: Uint8ClampedArray, c: Correction = NEUTRAL) => {
  const rgb = Array.from({ length: W * H }, (_, i) => applyCorrection([0, 1, 2].map((ch) => pixels[i * 4 + ch] / 255), c));
  const luma = rgb.map(([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b).sort((a, b) => a - b);
  const road = rgb.slice(36 * W); // a szürke út: ezen látszik a színeltolódás
  const mean = (ch: number) => road.reduce((s, p) => s + p[ch], 0) / road.length;
  return {
    middle: luma[luma.length >> 1],
    spread: luma[Math.floor(luma.length * 0.95)] - luma[Math.floor(luma.length * 0.05)],
    cast: Math.max(mean(0), mean(1), mean(2)) - Math.min(mean(0), mean(1), mean(2)),
  };
};
const fix = (pixels: Uint8ClampedArray) => suggest(pixels, W, H)!;

describe('automatikus képjavítás', () => {
  it('a jó képhez alig nyúl', () => {
    expect(impact(fix(image()))).toBeLessThan(0.07);
    expect(impact(NEUTRAL)).toBeCloseTo(0, 6);
  });

  it('a sötét, fakó képet világosítja és kontrasztosabbá teszi', () => {
    const dull = image((c) => c.map((v) => 0.1 + v * 0.38));
    const [before, after] = [look(dull), look(dull, fix(dull))];
    expect(after.middle).toBeGreaterThan(before.middle + 0.06);
    expect(after.spread).toBeGreaterThan(before.spread * 1.35);
  });

  it('a kékes színeltolódást csökkenti', () => {
    const cold = image(([r, g, b]) => [r * 0.88, g, b * 1.1]);
    const [before, after] = [look(cold), look(cold, fix(cold))];
    expect(after.cast).toBeLessThan(before.cast * 0.65);
  });

  it('a sárga lámpafényt is, ha van a képen fehér felület', () => {
    const warm = image((c, _, y) => (y < 14 ? [0.8, 0.8, 0.8] : c).map((v, ch) => v * [1.1, 0.98, 0.68][ch]));
    const [before, after] = [look(warm), look(warm, fix(warm))];
    expect(after.cast).toBeLessThan(before.cast * 0.75);
  });

  it('az esti jelenet este marad', () => {
    const night = image((c) => c.map((v) => v * 0.22));
    expect(look(night, fix(night)).middle).toBeLessThan(0.25);
  });

  it('a fekete-fehér videót nem színezi', () => {
    const grey = image((c) => c.map(() => (c[0] + c[1] + c[2]) / 3));
    const c = fix(grey);
    expect(c.saturation).toBe(1);
    c.gain.forEach((g) => expect(g).toBeCloseTo(1, 2));
  });

  it('a fekete sávok nem számítanak bele', () => {
    const boxed = image((c, x) => (x < 20 || x >= 60 ? [0, 0, 0] : c.map((v) => 0.12 + v * 0.4)));
    expect(fix(boxed).black).toBeGreaterThan(0.05);
  });

  it('fekete és fehér átmenetből nem von le következtetést', () => {
    expect(suggest(image(() => [0, 0, 0]), W, H)).toBeNull();
    expect(suggest(image(() => [1, 1, 1]), W, H)).toBeNull();
  });

  it('a mintákat súlyozva átlagolja', () => {
    const a = { ...NEUTRAL, gamma: 0.8 };
    expect(blend([{ correction: a, weight: 1 }, { correction: NEUTRAL, weight: 3 }]).gamma).toBeCloseTo(0.95);
    expect(blend([])).toEqual(NEUTRAL);
  });
});

describe('RGB-ből YUV, a felvétel színleírása szerint', () => {
  const plain = (r: number, g: number, b: number, colors: VideoColorSpaceInit) => {
    const out = toI420(new Uint8ClampedArray(Array.from({ length: 16 }, () => [r, g, b, 255]).flat()), 4, 4, colors);
    expect(out).toHaveLength(16 + 4 + 4);
    expect(new Set(out.subarray(0, 16)).size).toBe(1);
    return [out[0], out[16], out[20]];
  };
  // A szabványok ismert értékei a tiszta színekre.
  it.each([
    ['bt709', [255, 0, 0], [63, 102, 240]],
    ['bt709', [0, 255, 0], [173, 42, 26]],
    ['bt709', [0, 0, 255], [32, 240, 118]],
    ['smpte170m', [255, 0, 0], [81, 90, 240]],
    ['smpte170m', [0, 255, 0], [145, 54, 34]],
    ['bt470bg', [0, 0, 255], [41, 240, 110]],
    ['bt709', [255, 255, 255], [235, 128, 128]],
    ['bt709', [0, 0, 0], [16, 128, 128]],
  ] as const)('%s %j → %j', (matrix, [r, g, b], wanted) => {
    plain(r, g, b, { matrix }).forEach((v, i) => expect(Math.abs(v - wanted[i])).toBeLessThanOrEqual(1));
  });
  it('a hiányos színleírást úgy egészíti ki, ahogy a lejátszók értik', () => {
    expect(completeColors({}, 1920, 1080)).toEqual({ matrix: 'bt709', primaries: 'bt709', transfer: 'bt709', fullRange: false });
    expect(completeColors({}, 640, 480)).toEqual({ matrix: 'smpte170m', primaries: 'smpte170m', transfer: 'smpte170m', fullRange: false });
    expect(completeColors({ matrix: 'bt470bg', primaries: null, fullRange: true }, 1920, 1080))
      .toEqual({ matrix: 'bt470bg', primaries: 'bt470bg', transfer: 'smpte170m', fullRange: true });
  });
  it('teljes tartományú felvételnél 0-tól 255-ig', () => {
    expect(plain(0, 0, 0, { matrix: 'bt709', fullRange: true })).toEqual([0, 128, 128]);
    expect(plain(255, 255, 255, { matrix: 'bt709', fullRange: true })).toEqual([255, 128, 128]);
  });
});
