import { describe, expect, it } from 'vitest';
import { placeSound, silence, sliceSound, soundDuration, sourceTimeAt, type Pcm } from '../src/audio/pcm';
import { stretch } from '../src/audio/stretch';
import { frameTiming } from '../src/export/retime';
import { chapterAt, chapterText, placeChapters } from '../src/model/chapters';
import { canSpeed, canSplit, clipLength, isMuted, locate, removeRanges, setSpeed, split, toSegments, totalDuration, trim } from '../src/model/timeline';
import type { Clip } from '../src/model/types';
import { countJumps } from '../src/model/zoom';

const clip = (from: number, to: number, speed?: number): Clip => ({ id: `${from}`, sourceId: 'a', in: from, out: to, muted: false, ...(speed && { speed }) });

describe('gyorsított darab az idősávon', () => {
  const clips = [clip(0, 10), clip(10, 50, 4), clip(50, 60)];

  it('rövidebb lesz, és a helyek a felvétel jó pontjára mutatnak', () => {
    expect(totalDuration(clips)).toBe(30);
    expect(locate(clips, 15)).toMatchObject({ index: 1, start: 10, sourceTime: 30 });
    expect(locate(clips, 21)).toMatchObject({ index: 2, start: 20, sourceTime: 51 });
  });

  it('kettévágva és szélén húzva is gyors marad, és nem lesz túl rövid', () => {
    const [, a, b] = split(clips, 15);
    expect([a, b].map((c) => [c.in, c.out, c.speed])).toEqual([[10, 30, 4], [30, 50, 4]]);
    expect(canSplit(clips, 10.05)).toBe(false);
    expect(clipLength(trim(clips, 1, 'in', 49.99, 60)[1])).toBeCloseTo(0.1);
    expect(canSpeed(clip(0, 0.5), 8)).toBe(false);
  });

  it('egy része a kész videó ideje szerint vágható ki', () => {
    expect(removeRanges(clips, [{ from: 12, to: 13 }]).map((c) => [c.in, c.out])).toEqual([[0, 10], [10, 18], [22, 50], [50, 60]]);
  });

  it('a sebesség visszaállítható, és nem hagy nyomot', () => {
    expect(setSpeed(clips, 1, 1)[1]).toEqual(clip(10, 50));
    expect(setSpeed(clips, 0, 2)[0].speed).toBe(2);
  });

  it('mentéskor külön szakasz marad; 2× fölött néma; nem számít elrejtendő vágásnak', () => {
    expect(toSegments(clips).map((s) => [s.in, s.out, s.speed, s.muted])).toEqual([[0, 10, undefined, false], [10, 50, 4, true], [50, 60, undefined, false]]);
    expect(isMuted(clip(0, 5, 2))).toBe(false);
    expect(countJumps(toSegments(clips))).toBe(0);
    expect(toSegments([clip(0, 5, 2), clip(5, 10, 2)])).toHaveLength(1);
  });

  it('a fejezetek a felgyorsított részben is a jelenetnél maradnak', () => {
    const chapters = { intro: 'Eleje', items: [chapterAt([clip(0, 60)], 30, 'Közepe')!, chapterAt([clip(0, 60)], 55, 'Vége')!] };
    expect(chapterText(placeChapters(chapters, clips))).toBe('0:00 Eleje\n0:15 Közepe\n0:25 Vége');
  });

  it('a hang és a kép szakaszai ugyanoda esnek', () => {
    const sound = placeSound(clips);
    expect(soundDuration(sound)).toBe(30);
    expect(sound.map((s) => s.outStart)).toEqual([0, 10, 20]);
    expect(sourceTimeAt(sound[1], 15)).toBe(30);
    const part = sliceSound(sound, 15, 22);
    expect(part.map((s) => [s.start, s.end, s.outStart])).toEqual([[30, 50, 0], [50, 52, 5]]);
  });
});

describe('a képkockák válogatása', () => {
  const run = (speed: number, length: number, fps: number, rate = fps) => {
    const place = frameTiming({ start: 2, end: 2 + length, speed }, rate);
    return Array.from({ length: Math.round((length + 1) * fps) }, (_, i) => ({ i, at: place(2 + i / fps, 1 / fps) })).filter((x) => x.at)
      .map(({ i, at }) => ({ i, ...at! }));
  };

  it.each([[2, 30], [4, 30], [8, 30], [8, 29.97], [4, 60]])('%d× (%d fps): egyenletesen minden n-edik kocka', (speed, fps) => {
    const kept = run(speed, 8, fps);
    expect(kept.length).toBe(Math.round((8 / speed) * fps));
    kept.forEach((k, n) => {
      expect(Math.abs(k.i - n * speed)).toBeLessThanOrEqual(1);
      expect(k.offset).toBeCloseTo(n / fps);
    });
    expect(kept[kept.length - 1].offset + kept[kept.length - 1].duration).toBeCloseTo(8 / speed, 2);
  });

  it('1,5×: a kockaszám marad 30, minden harmadik kocka esik ki', () => {
    const kept = run(1.5, 4, 30);
    expect(kept.slice(0, 6).map((k) => k.i)).toEqual([0, 1, 3, 4, 6, 7]);
    expect(kept).toHaveLength(80);
  });

  it('ritkán változó képernyőfelvételnél a kocka tovább marad, nem lesz lyuk', () => {
    const kept = run(2, 6, 5, 30);
    kept.forEach((k, n) => expect(k.offset).toBeCloseTo(kept.slice(0, n).reduce((sum, p) => sum + p.duration, 0)));
    expect(kept).toHaveLength(30);
  });

  it('eredeti sebességnél minden kocka marad, csak a széleken vág', () => {
    const place = frameTiming({ start: 1, end: 2 }, 0);
    expect(place(0.99, 1 / 30)!.offset).toBe(0);
    expect(place(0.99, 1 / 30)!.duration).toBeCloseTo(0.99 + 1 / 30 - 1);
    expect(place(1.5, 1 / 30)).toEqual({ offset: 0.5, duration: expect.closeTo(1 / 30) });
    expect(place(1.9995, 1 / 30)).toBeNull();
  });
});

describe('gyorsabb hang', () => {
  const RATE = 48000;
  const make = (seconds: number, f: (t: number) => number): Pcm => {
    const x = Float32Array.from({ length: seconds * RATE }, (_, i) => f(i / RATE));
    return [x, x.slice()];
  };
  const run = async (input: Pcm, speed: number, frames = Math.round(input[0].length / speed)) => {
    async function* blocks() {
      for (let i = 0; i < input[0].length; i += 1024) yield [input[0].slice(i, i + 1024), input[1].slice(i, i + 1024)] as Pcm;
    }
    const out = silence(frames);
    let at = 0;
    for await (const [left, right] of stretch(blocks(), speed, RATE, frames)) {
      out[0].set(left, at);
      out[1].set(right, at);
      at += left.length;
    }
    expect(at).toBe(frames);
    return out;
  };
  const level = (x: Float32Array, from: number, to: number) => Math.sqrt(x.subarray(from, to).reduce((s, v) => s + v * v, 0) / (to - from));

  it.each([1.5, 2])('%d×: a hangmagasság és a hangerő megmarad', async (speed) => {
    const [out] = await run(make(4, (t) => 0.5 * Math.sin(2 * Math.PI * 220 * t)), speed);
    let crossings = 0;
    for (let i = 1; i < out.length; i++) if (out[i - 1] < 0 && out[i] >= 0) crossings++;
    expect(crossings / (out.length / RATE)).toBeCloseTo(220, -0.5);
    for (let i = 0; i + 2400 < out.length - 4800; i += 2400) expect(level(out, i, i + 2400)).toBeCloseTo(0.5 / Math.SQRT2, 1);
  });

  it.each([1.5, 2])('%d×: minden a helyén szól, nem csúszik el a képtől', async (speed) => {
    // Rövid hangok fél másodpercenként, mint a szótagok.
    const [out] = await run(make(20, (t) => (t % 0.5 < 0.1 ? 0.5 * Math.sin(2 * Math.PI * 180 * t) : 0)), speed);
    const window = RATE / 200;
    const loud = Array.from({ length: Math.floor(out.length / window) }, (_, i) => level(out, i * window, (i + 1) * window) > 0.1);
    const starts = loud.flatMap((on, i) => (on && !loud[i - 1] ? [(i * window) / RATE] : []));
    expect(starts).toHaveLength(40);
    starts.forEach((at, n) => expect(Math.abs(at - (n * 0.5) / speed)).toBeLessThan(0.02));
  });

  it('ha a felvétel hangja hamarabb véget ér, csenddel egészíti ki', async () => {
    const [out] = await run(make(1, () => 0.3), 2, 2 * RATE);
    expect(level(out, 0, 20000)).toBeCloseTo(0.3, 2);
    expect(level(out, 30000, out.length)).toBe(0);
  });
});
