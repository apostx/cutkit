import { describe, expect, it } from 'vitest';
import { Denoiser, NoiseProfiler } from '../src/audio/denoise';
import { through } from '../src/audio/enhance';
import { Fft } from '../src/audio/fft';
import { Limiter } from '../src/audio/limiter';
import { Gain, LoudnessMeter, RATE, TARGET_LUFS, integratedLoudness, levelingGains } from '../src/audio/loudness';
import { findSilences, silenceMeter, silencesToCut } from '../src/audio/silence';
import { sliceSound, type Pcm, type PlacedSegment, type Stage } from '../src/audio/pcm';

const make = (seconds: number, f: (t: number, i: number) => number, right = f): Pcm => {
  const n = Math.round(seconds * RATE);
  return [Float32Array.from({ length: n }, (_, i) => f(i / RATE, i)), Float32Array.from({ length: n }, (_, i) => right(i / RATE, i))];
};
/** Megismételhető fehérzaj. */
const noise = (level: number, seed = 1) => {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s / 2 ** 31 - 1) * level;
  };
};
async function run(input: Pcm, stages: Stage[], block = 1024): Promise<Pcm> {
  const out: Pcm[] = [];
  async function* source() {
    for (let i = 0; i < input[0].length; i += block) yield [input[0].slice(i, i + block), input[1].slice(i, i + block)] as Pcm;
  }
  for await (const b of through(source(), stages)) out.push(b);
  return [0, 1].map((ch) => Float32Array.from(out.flatMap((b) => [...b[ch]]))) as Pcm;
}
const loudness = (x: Pcm) => {
  const meter = new LoudnessMeter();
  meter.add(x);
  return integratedLoudness(meter.energies);
};
const rms = (x: Float32Array, from = 0, to = x.length) => {
  let sum = 0;
  for (let i = from; i < to; i++) sum += x[i] ** 2;
  return 10 * Math.log10(sum / (to - from) + 1e-20);
};
const peak = (x: Pcm) => x.reduce((m, ch) => ch.reduce((a, v) => Math.max(a, Math.abs(v)), m), 0);

it('FFT: helyes helyre teszi a hangot, és visszaalakítható', () => {
  for (const size of [1024, 2048]) {
    const fft = new Fft(size);
    const re = Float32Array.from({ length: size }, (_, i) => Math.cos((2 * Math.PI * 5 * i) / size));
    const im = Float32Array.from({ length: size }, (_, i) => Math.sin((2 * Math.PI * 9 * i) / size));
    const [r0, i0] = [re.slice(), im.slice()];
    fft.run(re, im);
    expect(re[5]).toBeCloseTo(size / 2, 1);
    expect(re[size - 5]).toBeCloseTo(size / 2, 1);
    expect(Math.abs(re[6]) + Math.abs(im[6])).toBeLessThan(0.05);
    fft.run(re, im, true);
    for (let i = 0; i < size; i += 37) {
      expect(re[i] / size).toBeCloseTo(r0[i], 4);
      expect(im[i] / size).toBeCloseTo(i0[i], 4);
    }
  }
});

describe('hangerő', () => {
  it('a szabvány próbajelét jól méri: 997 Hz, -23 dBFS → -23 LUFS', () => {
    const level = 10 ** (-23 / 20);
    expect(loudness(make(5, (t) => level * Math.sin(2 * Math.PI * 997 * t)))).toBeCloseTo(-23, 1);
  });

  it('a szünetek nem húzzák le a mért értéket', () => {
    const tone = (t: number) => 0.1 * Math.sin(2 * Math.PI * 997 * t);
    const steady = loudness(make(6, tone));
    expect(Math.abs(loudness(make(12, (t) => (t % 4 < 2 ? tone(t) : 0))) - steady)).toBeLessThan(1.2);
  });

  const level = async (input: Pcm) => {
    const meter = new LoudnessMeter();
    meter.add(input);
    return run(input, [new Gain(levelingGains(meter.energies)), new Limiter(10 ** (-1.5 / 20), 240, 1 / 3800)]);
  };

  it('halk felvételt a YouTube szintjére hoz, túlvezérlés nélkül', async () => {
    const random = noise(1);
    const out = await level(make(10, (t) => 0.02 * random() * (1 + (t % 1 < 0.02 ? 6 : 0))));
    expect(Math.abs(loudness(out) - TARGET_LUFS)).toBeLessThan(1);
    expect(peak(out)).toBeLessThanOrEqual(10 ** (-1.5 / 20) + 1e-6);
  });

  it('a halkabb részt közelebb hozza a hangosabbhoz, de a háttérzajt nem emeli külön', async () => {
    const random = noise(1);
    const input = make(45, (t) => random() * (t < 15 ? 0.02 : t < 30 ? 0.1 : 0.0008));
    const out = await level(input);
    const at = (x: Pcm, s: number) => rms(x[0], (s + 7) * RATE, (s + 8) * RATE);
    expect(at(input, 15) - at(input, 0)).toBeGreaterThan(13);
    expect(at(out, 15) - at(out, 0)).toBeLessThan(6);
    expect(at(out, 15) - at(out, 30)).toBeGreaterThan(35);
  });

  it('a teljes csend csend marad', async () => {
    expect(peak(await level(make(3, () => 0)))).toBe(0);
  });
});

describe('zajszűrés', () => {
  // Beszédszerű jel: hanglökések szünetekkel, alatta állandó zaj és búgás.
  const voice = (t: number) => (t % 1.2 < 0.7 ? 0.2 * Math.sin(2 * Math.PI * (300 + 150 * Math.sin(5 * t)) * t) : 0);
  const hiss = noise(0.02);
  const input = make(12, (t) => voice(t) + hiss() + 0.01 * Math.sin(2 * Math.PI * 100 * t));
  const clean = async (x: Pcm) => {
    const profiler = new NoiseProfiler();
    profiler.add(x);
    const profile = profiler.result();
    return run(x, [new Denoiser(() => profile)], 777);
  };

  it('a szünetben legalább 14 dB-lel halkabb, a hang megmarad és nem csúszik el', async () => {
    const out = await clean(input);
    expect(out[0]).toHaveLength(input[0].length);
    const pause = [6.85 * RATE, 7.1 * RATE] as const;
    expect(rms(input[0], ...pause) - rms(out[0], ...pause)).toBeGreaterThan(14);

    const similar = (lag: number) => {
      let xy = 0; let xx = 0; let yy = 0;
      for (let i = 3 * RATE; i < 5 * RATE; i++) {
        const v = voice(i / RATE);
        xy += v * out[0][i + lag]; xx += v * v; yy += out[0][i + lag] ** 2;
      }
      return xy / Math.sqrt(xx * yy);
    };
    expect(similar(0)).toBeGreaterThan(0.98);
    for (const lag of [-20, -5, 5, 20]) expect(similar(lag)).toBeLessThan(similar(0));
  });

  it('zajprofil nélkül bitre közel ugyanaz jön ki', async () => {
    const out = await run(input, [new Denoiser(() => null)]);
    let worst = 0;
    for (let i = 0; i < input[0].length; i++) worst = Math.max(worst, Math.abs(out[0][i] - input[0][i]));
    expect(worst).toBeLessThan(1e-4);
  });

  it('a sztereó arányok megmaradnak', async () => {
    const h = noise(0.01, 7);
    const out = await clean(make(8, (t) => voice(t) + h(), (t) => 0.25 * voice(t)));
    expect(rms(out[0], 4 * RATE, 5 * RATE) - rms(out[1], 4 * RATE, 5 * RATE)).toBeCloseTo(12, 0);
  });
});

describe('csendek', () => {
  // Beszéd 0–2, szünet 2–3,5, beszéd 3,5–5, rövid szünet 5–5,4, beszéd 5,4–7, csend a végéig (9).
  const talking = (t: number) => t < 2 || (t >= 3.5 && t < 5) || (t >= 5.4 && t < 7);
  const listen = (room: number, audible?: (t: number) => boolean) => {
    const hiss = noise(room);
    const meter = silenceMeter();
    meter.add(make(9, (t) => hiss() + (talking(t) ? 0.2 * Math.sin(2 * Math.PI * 400 * t) * (0.6 + 0.4 * Math.sin(20 * t)) : 0)));
    return findSilences(meter.energies, audible);
  };

  for (const [name, room] of [['csendes', 0.0002], ['zajos', 0.02]] as const) {
    it(`${name} szobában is megtalálja a szüneteket, a beszédbe nem vág bele`, () => {
      const found = listen(room);
      expect(found).toHaveLength(3);
      const cuts = silencesToCut(found, 1, 9);
      expect(cuts).toHaveLength(2);
      expect(cuts[0].from).toBeGreaterThan(2.1);
      expect(cuts[0].from).toBeLessThan(2.35);
      expect(cuts[0].to).toBeLessThan(3.4);
      expect(cuts[0].to).toBeGreaterThan(3.2);
      expect(cuts[1].to).toBe(9);
    });
  }

  it('a szándékosan néma részt nem veszi szünetnek', () => {
    expect(listen(0.0002, (t) => t < 7).every((s) => s.to <= 7.05)).toBe(true);
  });

  it('folyamatos hangban nincs mit vágni', () => {
    const meter = silenceMeter();
    meter.add(make(5, (t) => 0.2 * Math.sin(2 * Math.PI * 300 * t)));
    expect(findSilences(meter.energies)).toEqual([]);
  });
});

it('a hang egy része kivágható előnézethez', () => {
  const sound: PlacedSegment[] = [
    { sourceId: 'a', start: 10, end: 14, outStart: 0, muted: false },
    { sourceId: 'b', start: 0, end: 5, outStart: 4, muted: true },
  ];
  expect(sliceSound(sound, 3, 6, 2)).toEqual([
    { sourceId: 'a', start: 13, end: 14, outStart: 2, muted: false },
    { sourceId: 'b', start: 0, end: 2, outStart: 3, muted: true },
  ]);
});
