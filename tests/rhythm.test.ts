import { describe, expect, it } from 'vitest';
import { BeatTracker } from '../src/audio/beats';
import { RATE } from '../src/audio/loudness';
import type { Pcm } from '../src/audio/pcm';
import { cutToBeats, songBeats } from '../src/model/beat';
import { sceneTimes } from '../src/model/scenes';
import { REACTION, addMark, dropped, keptAt, type Mark } from '../src/model/sort';
import { clipLength, totalDuration } from '../src/model/timeline';
import type { Clip } from '../src/model/types';
import { SceneFinder } from '../src/picture/scenes';

let seed = 5;
const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

/** Dobalap: lábdob minden ütemen, cin félütemenként, pergő minden másodikon, alatta kitartott akkord. */
function drums(tempo: number, seconds: number, offset: number): Pcm {
  const out = new Float32Array(seconds * RATE);
  const hit = (at: number, length: number, make: (t: number) => number) => {
    const start = Math.round(at * RATE);
    for (let i = 0; i < length * RATE && start + i < out.length; i++) out[start + i] += make(i / RATE);
  };
  const beat = 60 / tempo;
  for (let k = 0; offset + k * beat < seconds; k++) {
    const t = offset + k * beat;
    hit(t, 0.18, (x) => 0.6 * Math.exp(-x * 22) * Math.sin(2 * Math.PI * (55 + 60 * Math.exp(-x * 40)) * x));
    for (const half of [0, 0.5]) hit(t + half * beat, 0.05, (x) => 0.12 * Math.exp(-x * 90) * noise());
    if (k % 2) hit(t, 0.12, (x) => 0.3 * Math.exp(-x * 30) * noise());
  }
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    for (const f of [220, 277, 330]) out[i] += 0.06 * Math.sin(2 * Math.PI * f * t) * (1 + 0.3 * Math.sin(t));
  }
  return [out, out];
}

describe('ütemkeresés', () => {
  for (const [tempo, offset] of [[72, 0.3], [96, 0.11], [120, 0.25], [128, 0], [150, 0.17]]) {
    it(`${tempo} ütem percenként`, () => {
      const tracker = new BeatTracker();
      const [left] = drums(tempo, 20, offset);
      for (let i = 0; i < left.length; i += 5000) tracker.add([left.slice(i, i + 5000), left.slice(i, i + 5000)]);
      const { beats, tempo: found } = tracker.finish();
      // A kétszeres tempó is jó: vágni a félütemre is lehet.
      const times = Math.round(found / tempo);
      expect([1, 2]).toContain(times);
      expect(Math.abs(found / times - tempo)).toBeLessThanOrEqual(2);
      const period = 60 / tempo / times;
      const errors = beats.slice(1, -1).map((b) => Math.abs(((b - offset + period / 2) % period) - period / 2));
      expect(errors.filter((e) => e < 0.035).length / errors.length).toBeGreaterThan(0.95);
    });
  }
  it('ritmus nélkül nem talál ki ütemeket', () => {
    for (const make of [(t: number) => 0.2 * Math.sin(2 * Math.PI * 220 * t), () => 0.1 * noise(), () => 0]) {
      const tracker = new BeatTracker();
      const sound = Float32Array.from({ length: 12 * RATE }, (_, i) => make(i / RATE));
      tracker.add([sound, sound]);
      expect(tracker.finish().beats).toEqual([]);
    }
  });
});

describe('vágás az ütemre', () => {
  const clip = (from: number, to: number, more: Partial<Clip> = {}): Clip => ({ id: `${from}`, sourceId: 'a', in: from, out: to, muted: false, ...more });
  const beats = Array.from({ length: 200 }, (_, i) => i * 0.5);
  const sources = new Map([['a', { duration: 100 }], ['rövid', { duration: 1.2 }]]);
  const edges = (clips: Clip[]) => clips.reduce<number[]>((list, c) => [...list, (list[list.length - 1] ?? 0) + clipLength(c)], []).slice(0, -1);

  it('minden vágás ütemre kerül, a legközelebbire', () => {
    const cut = cutToBeats([clip(0, 2.1), clip(10, 12.9), clip(20, 24)], beats, sources, null);
    expect(edges(cut).map((t) => +t.toFixed(3))).toEqual([2, 5]);
    expect(cut[2]).toEqual(clip(20, 24)); // az utolsó marad
  });
  it('adott ütemenként vált, és amihez nincs elég felvétel, az rövidebb', () => {
    const cut = cutToBeats([clip(0, 9), clip(0, 1, { sourceId: 'rövid' }), clip(30, 33, { speed: 2 }), clip(50, 60)], beats, sources, 4);
    expect(edges(cut).map((t) => +t.toFixed(3))).toEqual([2, 3, 5]);
    expect(cut[2].out - cut[2].in).toBeCloseTo(4);
  });
  it('az intró marad, utána is ütemre vált; az állókép is igazodik', () => {
    const cut = cutToBeats([clip(0, 1.3, { fixed: 'intro' }), clip(5, 5.004, { freeze: true, speed: 0.002 }), clip(8, 20)], beats, sources, 2);
    expect(edges(cut).map((t) => +t.toFixed(3))).toEqual([1.3, 2]);
    expect(totalDuration(cut)).toBeCloseTo(14);
  });
  it('rövid zenénél az ismétlésekben is ott vannak az ütemek', () => {
    const list = songBeats([0.5, 1, 1.5, 9.9], { duration: 10, loudness: -14 }, 20);
    expect(list.slice(0, 3)).toEqual([0.5, 1, 1.5]);
    expect(list.slice(3, 6).map((t) => +t.toFixed(1))).toEqual([8.5, 9, 9.5]); // 2 mp-es átúsztatással 8 mp-enként kezdődik újra
  });
});

describe('jelenetváltás', () => {
  const frame = (r: number, g: number, b: number, shift = 0) => {
    const data = new Uint8ClampedArray(48 * 27 * 4);
    for (let i = 0; i < 48 * 27; i++) {
      const light = ((i + shift) % 48) * 1.5;
      data.set([r + light, g + light, b + light, 255], i * 4);
    }
    return data;
  };
  const run = (make: (i: number) => Uint8ClampedArray, count = 120) => {
    const finder = new SceneFinder();
    for (let i = 0; i < count; i++) finder.add({ time: i / 30, pixels: make(i) });
    return finder.finish().map((t) => Math.round(t * 30));
  };

  it('a váltás első kockáját adja, a végén és az elején is', () => {
    expect(run((i) => (i < 40 ? frame(40, 60, 90, i) : i < 117 ? frame(120, 90, 40, i) : frame(20, 20, 20)))).toEqual([40, 117]);
  });
  it('a gyors mozgás, a villanás és a lassú elsötétülés nem váltás', () => {
    expect(run((i) => frame(60, 60, 60, i * 7))).toEqual([]);
    expect(run((i) => (i === 50 || i === 51 ? frame(200, 200, 200) : frame(60, 60, 60)))).toEqual([]);
    expect(run((i) => frame(150 - i, 150 - i, 150 - i))).toEqual([]);
  });
});

it('jelenetek az idősávon: a vágást és a sebességet követi, morzsa nélkül', () => {
  const clip = (from: number, to: number, more: Partial<Clip> = {}): Clip => ({ id: `${from}`, sourceId: 'a', in: from, out: to, muted: false, ...more });
  const cuts = [2, 5, 5.4, 9, 30].map((time) => ({ sourceId: 'a', time }));
  expect(sceneTimes(cuts, [clip(0, 10)], 1)).toEqual([2, 5, 9]);
  expect(sceneTimes(cuts, [clip(4, 10, { speed: 2 }), clip(0, 3)], 0.19).map((t) => +t.toFixed(3))).toEqual([0.5, 0.7, 2.5, 5]);
  expect(sceneTimes(cuts, [clip(0, 10, { fixed: 'intro' }), clip(0, 10, { sourceId: 'b' })], 1)).toEqual([]);
});

describe('gyors válogatás', () => {
  it('lejátszás közben a reakcióidővel előbbről számít, állva pontosan', () => {
    let marks: Mark[] = addMark([], 10, false, true);
    marks = addMark(marks, 20, true, false);
    expect(dropped(marks, 60)).toEqual([{ from: 10 - REACTION, to: 20 }]);
    expect([keptAt(marks, 5), keptAt(marks, 15), keptAt(marks, 25)]).toEqual([true, false, true]);
    expect(dropped(addMark(marks, 50, false, false), 60)).toEqual([{ from: 9.5, to: 20 }, { from: 50, to: 60 }]);
  });
  it('visszatekerve felülírható, és a fölösleges jel nem marad meg', () => {
    const marks = addMark(addMark([], 10, false, false), 20, true, false);
    expect(dropped(addMark(marks, 10, true, false), 60)).toEqual([]);
    expect(addMark([], 5, true, false)).toEqual([]);
    expect(addMark(marks, 30, true, false)).toHaveLength(2);
  });
});
