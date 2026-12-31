import { describe, expect, it } from 'vitest';
import { blooperRange, findBloopers } from '../src/audio/bloopers';
import { ClapListener, findHits, findSignals } from '../src/audio/claps';
import { RATE } from '../src/audio/loudness';
import { VoicePrint } from '../src/audio/voiceprint';

let seed = 1;
const random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 2 ** 31 - 1;
};
/** Csúszó hangmagasságú, felhangos „beszéd”; a `word` határozza meg, mit mond, a `speed` azt, milyen gyorsan. */
const voice = (word: number, speed = 1) => (t: number) => {
  const u = t * speed;
  const syllable = Math.abs(Math.sin(Math.PI * 3.1 * u)) ** 0.5;
  const pitch = 140 + 25 * Math.sin(1.7 * u + word);
  const formant = 500 + 380 * Math.sin(2.3 * u * (1 + 0.21 * word) + 2 * word) + 160 * word;
  let sum = 0;
  for (let h = 1; h < 24; h++) sum += Math.sin(2 * Math.PI * pitch * h * t) * Math.exp(-(((h * pitch - formant) / 260) ** 2));
  return 0.12 * syllable * sum;
};
const clap = (t: number) => (t < 0.2 ? 0.8 * random() * Math.exp(-t * 80) : 0);
const track = (seconds: number, parts: [from: number, to: number, f: (t: number) => number][]) => {
  seed = 1;
  const out = new Float32Array(seconds * RATE);
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    out[i] = 0.0005 * random();
    for (const [from, to, f] of parts) if (t >= from && t < to) out[i] += f(t - from);
  }
  return out;
};
const signalsIn = (x: Float32Array) => {
  const listener = new ClapListener();
  listener.add([x as Float32Array<ArrayBuffer>, x as Float32Array<ArrayBuffer>]);
  return findSignals(findHits(listener.highs));
};

describe('tapsfelismerés', () => {
  const talk: [number, number, (t: number) => number][] = [[0.5, 3, voice(1)], [6, 9, voice(2)]];

  it('megtalálja a dupla és a tripla tapsot', () => {
    const [double, ...rest] = signalsIn(track(10, [...talk, [4, 4.3, clap], [4.4, 4.7, clap]]));
    expect(rest).toHaveLength(0);
    expect(double.from).toBeCloseTo(4, 1);
    expect(double.to).toBeCloseTo(4.4, 1);
    const [triple] = signalsIn(track(10, [...talk, [4, 4.3, clap], [4.4, 4.7, clap], [4.8, 5.1, clap]]));
    expect(triple.to).toBeCloseTo(4.8, 1);
  });

  it('az egyetlen taps, a beszéd és a tapsvihar nem jelzés', () => {
    expect(signalsIn(track(10, talk))).toEqual([]);
    expect(signalsIn(track(10, [...talk, [4, 4.3, clap]]))).toEqual([]);
    const applause = Array.from({ length: 9 }, (_, i): [number, number, (t: number) => number] => [3.4 + i * 0.27, 3.6 + i * 0.27, clap]);
    expect(signalsIn(track(10, [...talk, ...applause]))).toEqual([]);
  });
});

it('hanglenyomat: az újramondott kezdet közel van, más mondat messze', () => {
  const x = track(9, [[0, 2, voice(1)], [3, 5, voice(1, 1.12)], [6, 8, voice(3)]]) as Float32Array<ArrayBuffer>;
  const print = new VoicePrint();
  print.add([x, x]);
  expect(print.distance(0, 3)).toBeLessThan(0.55);
  expect(print.distance(0, 6)).toBeGreaterThan(0.65);
});

describe('mit kell kivágni', () => {
  // A mondat: 5–7, megakadás 7–7,7, 7,7–9; taps 9,5 és 9,9; újra 11-től. Előtte jó mondat: 1–4.
  const silences = [{ from: 0, to: 1 }, { from: 4, to: 5 }, { from: 7, to: 7.7 }, { from: 9, to: 9.5 }, { from: 10, to: 11 }, { from: 14, to: 15 }];
  const signals = [{ from: 9.5, to: 9.9 }];

  it('ott kezdi, ahol ugyanazt a mondatot először mondták', () => {
    const [b] = findBloopers(signals, silences, 20, (at) => (at === 5 ? 0.3 : 0.9));
    expect(b.matched).toBe(true);
    expect(blooperRange(b)).toEqual({ from: 4.2, to: 10.85 });
  });

  it('egyezés nélkül az utolsó hosszabb szünetig megy vissza, és onnan léptethető', () => {
    const [b] = findBloopers(signals, silences, 20, () => 0.9);
    expect(b.matched).toBe(false);
    expect(b.starts.map((s) => Math.round(s * 10) / 10)).toEqual([7.2, 4.2, 0.2, 0]);
    expect(blooperRange(b).from).toBeCloseTo(7.2);
  });

  it('két egymás utáni baki nem lóg egymásba', () => {
    const twice = [...signals, { from: 14.4, to: 14.8 }];
    const [a, b] = findBloopers(twice, [...silences, { from: 14.9, to: 16 }], 20, (_, next) => (next === 11 ? 0.9 : 0.4)).map(blooperRange);
    expect(b.from).toBeGreaterThanOrEqual(a.to);
  });

  it('ha a taps után nincs folytatás, a végéig vág', () => {
    const [b] = findBloopers([{ from: 18.5, to: 19 }], [...silences, { from: 19.1, to: 20 }], 20, () => 0.2);
    expect(b.to).toBe(20);
    expect(b.matched).toBe(false);
  });
});
