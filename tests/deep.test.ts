import { describe, expect, it } from 'vitest';
import { BANDS, DEEP, ORDER, WIDTHS, boostFor, deepClean, type DeepModel } from '../src/audio/deep';
import { Fft960 } from '../src/audio/fft960';
import type { Pcm } from '../src/audio/pcm';

async function* blocks(signal: Pcm, size = 777) {
  for (let i = 0; i < signal[0].length; i += size) yield [signal[0].slice(i, i + size), signal[1].slice(i, i + size)] as Pcm;
}
const collect = async (stream: AsyncIterable<Pcm>): Promise<Pcm> => {
  const parts: Pcm[] = [];
  for await (const part of stream) parts.push(part);
  return [0, 1].map((ch) => Float32Array.from(parts.flatMap((p) => [...p[ch]]))) as Pcm;
};
/** Háló, ami minden sávot `gain`-nel enged át, és a mély szűrője is csak a mostani ablakot szorozza vele. */
const flat = (gain: number, seen?: number[]): DeepModel => async (_bands, _low, frames) => {
  seen?.push(frames);
  const filter = new Float32Array(ORDER * frames * DEEP * 2);
  for (let i = 2 * frames * DEEP; i < 3 * frames * DEEP; i++) filter[2 * i] = gain;
  return { mask: new Float32Array(frames * BANDS).fill(gain), filter };
};
const sound = (length: number): Pcm => [Float32Array.from({ length }, (_, i) => 0.3 * Math.sin(i * 0.05) + 0.1 * Math.sin(i * 0.9)), Float32Array.from({ length }, (_, i) => 0.2 * Math.cos(i * 0.11))];

describe('erős zajszűrés', () => {
  it('a 960 pontos átalakítás megegyezik a közvetlenül számolttal, és visszaalakítható', () => {
    const [re, im] = [0, 1].map((k) => Float32Array.from({ length: 960 }, (_, i) => Math.sin(i * i * 0.013 + k)));
    const [a, b] = [re.slice(), im.slice()];
    const fft = new Fft960();
    fft.run(a, b);
    for (const k of [0, 1, 17, 480, 481, 959]) {
      let [x, y] = [0, 0];
      for (let n = 0; n < 960; n++) {
        const angle = (-2 * Math.PI * k * n) / 960;
        x += re[n] * Math.cos(angle) - im[n] * Math.sin(angle);
        y += re[n] * Math.sin(angle) + im[n] * Math.cos(angle);
      }
      expect(a[k]).toBeCloseTo(x, 2);
      expect(b[k]).toBeCloseTo(y, 2);
    }
    fft.run(a, b, true);
    expect(Math.max(...a.map((v, i) => Math.abs(v / 960 - re[i])))).toBeLessThan(1e-5);
  });

  it('a sávok ugyanazok, amikkel a hálót tanították', () => {
    expect(WIDTHS).toEqual([2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 5, 5, 7, 7, 8, 10, 12, 13, 15, 18, 20, 24, 28, 31, 37, 42, 50, 56, 67]);
  });

  it('ha a háló mindent átenged, mintára pontosan ugyanaz jön ki, bármilyen hosszú a hang', async () => {
    for (const length of [1, 479, 480, 5000, 10 * 48_000 + 123]) {
      const input = sound(length);
      const output = await collect(deepClean(blocks(input), flat(1)));
      for (const ch of [0, 1]) {
        expect(output[ch].length).toBe(length);
        let worst = 0;
        for (let i = 0; i < length; i++) worst = Math.max(worst, Math.abs(output[ch][i] - input[ch][i]));
        expect(worst).toBeLessThan(1e-4);
      }
    }
  });

  it('amit a háló nem enged át, abból csak egy csipetnyi marad; az intróhoz nem nyúl', async () => {
    const input = sound(96_000);
    const output = await collect(deepClean(blocks(input), flat(0), (frame) => (frame < 48_000 ? 0 : 1)));
    expect(Math.abs(output[0][20_000] - input[0][20_000])).toBeLessThan(1e-4);
    const loudest = (from: number, to: number, signal: Float32Array) => signal.subarray(from, to).reduce((a, b) => Math.max(a, Math.abs(b)), 0);
    expect(loudest(50_000, 90_000, output[0]) / loudest(50_000, 90_000, input[0])).toBeCloseTo(0.04, 2);
  });

  it('hosszú hangot darabokban ad a hálónak', { timeout: 30_000 }, async () => {
    const seen: number[] = [];
    await collect(deepClean(blocks(sound(25 * 48_000), 48_000), flat(1, seen)));
    expect(seen.length).toBe(3);
    expect(Math.max(...seen)).toBeLessThan(1200);
  });

  it('halk beszédet a szokásos szintre emel a hálónak, hangosat halkít', () => {
    expect(boostFor(-28)).toBeCloseTo(1);
    expect(boostFor(-48)).toBeCloseTo(10);
    expect(boostFor(-8)).toBeCloseTo(0.1);
    expect(boostFor(-Infinity)).toBe(1);
  });
});
