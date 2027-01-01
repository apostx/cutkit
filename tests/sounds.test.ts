import { describe, expect, it } from 'vitest';
import { bestShift } from '../src/audio/align';
import { EFFECTS, toWav } from '../src/audio/effects';
import { DUCKED, duckAt } from '../src/audio/duck';
import { planMusic } from '../src/audio/music';
import { placeSounds, soundAt, withDubs, type SoundItem } from '../src/model/sounds';
import { removeRanges } from '../src/model/timeline';
import type { Clip, Source } from '../src/model/types';

const clips: Clip[] = [{ id: 'a', sourceId: 'a', in: 0, out: 60, muted: false }];
const item = (time: number, more: Partial<SoundItem> = {}): SoundItem => ({ id: `s${time}`, kind: 'voice', name: 'Narráció', sourceId: 'a', time, length: 5, mediaId: 'm', start: 0, gain: 1, ...more });

describe('narráció és effektek', () => {
  it('a jelenethez kötődnek', () => {
    expect(placeSounds([item(20)], removeRanges(clips, [{ from: 5, to: 15 }])).map(({ from, to }) => [from, to])).toEqual([[10, 15]]);
    expect(placeSounds([item(20)], removeRanges(clips, [{ from: 10, to: 40 }]))).toEqual([]);
    expect(soundAt(clips, 60, item(0))!.time).toBeCloseTo(59.9);
  });
  it('narráció alatt a videó hangja lágyan halkul, effekt alatt nem', () => {
    const items = [{ from: 10, to: 15, duck: true }, { from: 30, to: 31 }];
    expect([5, 12, 30.5].map((t) => duckAt(items, t))).toEqual([1, expect.closeTo(DUCKED), 1]);
    expect(duckAt(items, 9.8)).toBeGreaterThan(DUCKED);
    expect(duckAt(items, 9.8)).toBeLessThan(1);
    for (let t = 9; t < 16; t += 0.01) expect(Math.abs(duckAt(items, t + 0.01) - duckAt(items, t))).toBeLessThan(0.03);
  });
  it('narráció alatt a zene is lehalkul, akkor is, ha a videóban nem beszél senki', () => {
    const sound = [{ sourceId: 'a', start: 0, end: 60, outStart: 0, muted: false }];
    const plan = planMusic(sound, new Map(), { duration: 90, loudness: -14 }, 'medium', false, [{ from: 20, to: 30 }]);
    expect(20 * Math.log10(plan.gainAt(25) / plan.gainAt(10))).toBeCloseTo(-9);
  });
  it('a külön mikrofon a felvételhez tartozik, az eredeti lista érintetlen', () => {
    const source = (id: string) => ({ id, file: new File([], id), url: id, hasAudio: false }) as Source;
    const sources = new Map(['a', 'mic'].map((id) => [id, source(id)]));
    expect(withDubs(sources, { a: { mediaId: 'mic', offset: 2 } }).get('a')).toMatchObject({ hasAudio: true, dub: { url: 'mic', offset: 2 } });
    expect(sources.get('a')!.dub).toBeUndefined();
    expect(withDubs(sources, {})).toBe(sources);
    expect(withDubs(sources, { a: { mediaId: 'nincs', offset: 0 } }).get('a')!.dub).toBeUndefined();
  });
});

describe('igazítás', () => {
  const random = (seed: number) => () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
  it('zajos, hangosabb másolatban is megtalálja az eltolást, mindkét irányban', () => {
    const r = random(5);
    const own = Float32Array.from({ length: 6000 }, () => (r() > 0.93 ? r() : 0));
    for (const shift of [230, -410]) {
      const other = Float32Array.from({ length: 7000 }, (_, i) => 1.6 * (own[i - shift] ?? 0) + 0.25 * r());
      const found = bestShift(other.map((v) => v - 0.18), own.map((v) => v - 0.035), 50);
      expect(found.shift).toBe(shift);
      expect(found.sure).toBeGreaterThan(2);
    }
  });
  it('ha a két hang nem tartozik össze, bizonytalan', () => {
    const [a, b] = [random(1), random(99)];
    const make = (r: () => number) => Float32Array.from({ length: 6000 }, () => (r() > 0.93 ? r() : 0) - 0.035);
    expect(bestShift(make(a), make(b), 50).sure).toBeLessThan(1.3);
  });
});

describe('beépített effektek', () => {
  it.each(EFFECTS.map((e) => [e.name, e] as const))('%s: hallható, nem torz, és nem kattan a végén', (_, { render }) => {
    const samples = render();
    const peak = samples.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    expect(peak).toBeCloseTo(0.7, 1);
    expect(samples.length / 48000).toBeLessThan(1.5);
    expect(Math.abs(samples[samples.length - 1])).toBeLessThan(0.01);
    expect(samples.every(Number.isFinite)).toBe(true);
  });
  it('szabályos WAV fájl lesz belőle', async () => {
    const view = new DataView(await toWav(new Float32Array([0, 0.5, -1]), 'próba').arrayBuffer());
    expect([view.byteLength, view.getUint32(24, true), view.getUint32(40, true), view.getInt16(46, true), view.getInt16(48, true)]).toEqual([50, 48000, 6, 16383, -32767]);
  });
});
