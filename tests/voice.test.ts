import { describe, expect, it } from 'vitest';
import { RATE } from '../src/audio/loudness';
import { planMusic, type Song, type Speech } from '../src/audio/music';
import type { Pcm } from '../src/audio/pcm';
import { Voice } from '../src/audio/voice';
import { placeSongs, sliceSongs, type SongPart } from '../src/model/songs';
import { popScale } from '../src/model/titles';
import type { Clip, Music, Source } from '../src/model/types';

const tone = (hz: number, gain: number, seconds = 1) => Float32Array.from({ length: seconds * RATE }, (_, i) => gain * Math.sin((2 * Math.PI * hz * i) / RATE));
const rms = (x: Float32Array) => Math.sqrt(x.subarray(x.length / 2).reduce((s, v) => s + v * v, 0) / (x.length / 2));
const shape = (x: Float32Array, level: number | null = 0.1) => {
  const voice = new Voice(() => level);
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i += 777) out.set(voice.push([x.slice(i, i + 777), x.slice(i, i + 777)] as Pcm)[0], i);
  return out;
};
const change = (hz: number, gain: number) => 20 * Math.log10(rms(shape(tone(hz, gain))) / rms(tone(hz, gain)));

describe('teltebb beszédhang', () => {
  it('a mélyet kiemeli, a dübörgést kiszedi, a közepét nagyjából hagyja', () => {
    expect(change(140, 0.05)).toBeGreaterThan(3);
    expect(change(30, 0.05)).toBeLessThan(-8);
    expect(Math.abs(change(1200, 0.05) - 1.6)).toBeLessThan(1);
  });
  it('az erős sziszegést halkítja, a gyengét nem', () => {
    expect(change(7000, 0.1)).toBeLessThan(change(7000, 0.005) - 4);
  });
  it('a hangos részeket visszafogja', () => {
    expect(change(1000, 0.1) - change(1000, 0.5)).toBeGreaterThan(4);
  });
  it('az intróhoz nem nyúl', () => {
    const x = tone(150, 0.2);
    const out = shape(x, null);
    expect(out.every((v, i) => Math.abs(v - x[i]) < 1e-6)).toBe(true);
  });
});

describe('több zene', () => {
  const clip = (from: number, to: number): Clip => ({ id: `${from}`, sourceId: 'a', in: from, out: to, muted: false });
  const clips = [clip(0, 40), clip(60, 100)];
  const song = { duration: 30, loudness: -14, volume: 'medium' as const };
  const main = { ...song, id: 'm', name: 'Első', file: 'f1' as unknown as File } satisfies Music;
  const sources = new Map([['x', { file: 'f2' as unknown as File } as Source]]);
  const part = (id: string, time: number, name: string | null): SongPart => ({ id, sourceId: 'a', time, song: name === null ? null : { ...song, mediaId: 'x', name } });

  it('mindegyik a következőig szól, vágás után is a jeleneténél vált, és lehet köztük csend', () => {
    const placed = placeSongs(main, [part('p', 70, 'Második'), part('q', 90, null)], clips, sources);
    expect(placed.map(({ name, from, to }) => [name, from, to])).toEqual([['Első', 0, 50], ['Második', 50, 70]]);
    expect(placeSongs(null, [part('p', 10, 'Második')], clips, sources).map(({ from, to }) => [from, to])).toEqual([[10, Infinity]]);
    expect(placeSongs(main, [part('p', 0, 'Második')], clips, sources).map(({ name }) => name)).toEqual(['Második']);
  });
  it('a részlet zenéi a részlet elejétől számítanak', () => {
    expect(sliceSongs([{ from: 0, to: 50 }, { from: 50, to: Infinity }], 40, 60)).toEqual([{ from: 0, to: 10 }, { from: 10, to: Infinity }]);
    expect(sliceSongs([{ from: 0, to: 50 }], 60, 70)).toEqual([]);
  });
  it('a váltásnál az egyik épp annyit halkul, amennyit a másik erősödik', () => {
    const sound = [{ sourceId: 'a', start: 0, end: 100, outStart: 0, muted: false }];
    const plans = [{ from: 0, to: 50 }, { from: 50, to: Infinity }].map((w) => planMusic(sound, new Map<string, Speech>(), song as Song, 'medium', false, [], w));
    const gains = (t: number) => plans.map((p) => p.gainAt(t));
    const steady = gains(20)[0];
    expect(gains(20)[1]).toBe(0);
    for (const t of [50.2, 50.75, 51.3]) expect(Math.hypot(...gains(t))).toBeCloseTo(steady, 4);
    expect(gains(52)[0]).toBe(0);
    expect(gains(52)[1]).toBeCloseTo(steady, 4);
    expect(plans[1].start).toBe(50);
  });
});

describe('felpattanó felirat', () => {
  it('kicsiről indul, kicsit túllő, aztán pont akkora, mint kell', () => {
    expect(popScale(0)).toBeCloseTo(0.6);
    expect(Math.max(...Array.from({ length: 30 }, (_, i) => popScale(i / 100)))).toBeCloseTo(1.12, 1);
    expect(popScale(0.18)).toBeCloseTo(1);
    expect(popScale(5)).toBe(1);
  });
});
