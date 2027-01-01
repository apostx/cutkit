import { describe, expect, it } from 'vitest';
import { placeSound, sliceSound } from '../src/audio/pcm';
import { frameTiming } from '../src/export/retime';
import { ghostAlpha, ghostMotion, nearestCut, placeDissolves, setDissolve } from '../src/model/dissolves';
import { logoRange } from '../src/model/logo';
import { clipLength, isMuted, removeRanges, split, toSegments, totalDuration } from '../src/model/timeline';
import type { Clip, Dissolve } from '../src/model/types';

const cross: Dissolve = { kind: 'cross', length: 1 };
const clip = (from: number, to: number, more: Partial<Clip> = {}): Clip => ({ id: `${from}`, sourceId: 'a', in: from, out: to, muted: false, ...more });

describe('átúszás', () => {
  const clips = [clip(0, 10), clip(20, 30, { dissolve: cross })];

  it('a vágás előtt a következő eleje dereng fel, utána az előző folytatása halványul el; a hossz nem változik', () => {
    expect(totalDuration(clips)).toBe(20);
    const [a, b] = placeDissolves(clips);
    expect(a).toMatchObject({ from: 9.5, to: 10, start: 19.5, fade: [0, 0.5] });
    expect(b).toMatchObject({ from: 10, to: 10.5, start: 10, fade: [0.5, 0] });
    expect(ghostAlpha(a, 9.75)).toBeCloseTo(0.25);
    expect([a.coverAt > 10, b.coverAt < 10]).toEqual([true, true]); // mindkettőre a saját jelenete kitakarása kerül
  });
  it('rövid darabnál rövidebb, feketén át teljesen elsötétül, gyorsított darabnál gyorsan jár', () => {
    expect(placeDissolves([clip(0, 10), clip(20, 20.4, { dissolve: cross })])[0].from).toBeCloseTo(9.8);
    expect(placeDissolves([clip(0, 10), clip(20, 30, { dissolve: { kind: 'black', length: 1 } })]).map((g) => [g.sourceId, ...g.fade])).toEqual([[null, 0, 1], [null, 1, 0]]);
    expect(placeDissolves([clip(0, 10), clip(20, 30, { dissolve: cross, speed: 2 })])[0].start).toBe(19);
  });
  it('kettévágásnál és kivágásnál csak az eredeti elején marad meg', () => {
    expect(split(clips, 15).map((c) => !!c.dissolve)).toEqual([false, true, false]);
    expect(removeRanges(clips, [{ from: 12, to: 14 }]).map((c) => !!c.dissolve)).toEqual([false, true, false]);
    expect(toSegments([clip(0, 10), clip(10, 20, { dissolve: cross })])).toHaveLength(2);
  });
  it('egyszerre mindenhová beállítható és törölhető', () => {
    const three = [clip(0, 5), clip(10, 15), clip(20, 25)];
    expect(setDissolve(three, 'all', cross).map((c) => !!c.dissolve)).toEqual([false, true, true]);
    expect(setDissolve(setDissolve(three, 'all', cross), 2, null).map((c) => !!c.dissolve)).toEqual([false, true, false]);
    expect([0, 6, 9, 14].map((t) => nearestCut(three, t))).toEqual([1, 1, 2, 2]);
  });
  it('a hang is lágyan vált, részletnél csak ott, ahol a vágás benne van', () => {
    const sound = placeSound(toSegments(clips));
    expect(sound.map((s) => [s.fadeIn, s.fadeOut])).toEqual([[undefined, 0.5], [0.5, undefined]]);
    expect(sliceSound(sound, 2, 8).map((s) => s.fadeOut)).toEqual([undefined]);
    expect(sliceSound(sound, 5, 15).map((s) => [s.fadeIn, s.fadeOut])).toEqual([[undefined, 0.5], [0.5, undefined]]);
  });
});

describe('lassítás', () => {
  it('hosszabb lesz és néma', () => {
    expect(clipLength(clip(0, 10, { speed: 0.25 }))).toBe(40);
    expect(isMuted(clip(0, 10, { speed: 0.5 }))).toBe(true);
  });
  it('a kockák tovább állnak, hézag nélkül; nagy képkockaszámú felvételnél folyamatos', () => {
    for (const [speed, fps, rate] of [[0.5, 30, 30], [0.25, 120, 60]]) {
      const place = frameTiming({ start: 1, end: 3, speed }, rate);
      const kept = Array.from({ length: 2 * fps }, (_, i) => place(1 + i / fps, 1 / fps)!).filter(Boolean);
      expect(kept).toHaveLength(2 * fps);
      kept.forEach((k, i) => expect(k.offset).toBeCloseTo(i / fps / speed, 5));
      expect(kept.at(-1)!.offset + kept.at(-1)!.duration).toBeCloseTo(2 / speed);
    }
  });
});

it('a logó az intrón és az outrón nem látszik', () => {
  expect(logoRange([clip(0, 5, { fixed: 'intro' }), clip(0, 10), clip(20, 30), clip(0, 4, { fixed: 'outro' })])).toEqual({ from: 5, to: 25 });
  expect(logoRange([clip(0, 5, { fixed: 'intro' })])).toBeNull();
});

describe('mozgó átmenetek', () => {
  it('csúszásnál a két kép szélei végig összeérnek, és a közepén folytonos', () => {
    for (const kind of ['slide', 'whip'] as const) {
      const [a, b] = placeDissolves([clip(0, 10), clip(20, 30, { dissolve: { kind, length: 1 } })]);
      for (const t of [9.5, 9.7, 9.99]) expect(ghostMotion(a, t).ghost.x - ghostMotion(a, t).base.x).toBeCloseTo(1);
      for (const t of [10, 10.2, 10.49]) expect(ghostMotion(b, t).base.x - ghostMotion(b, t).ghost.x).toBeCloseTo(1);
      expect(ghostMotion(a, 9.5).base.x).toBeCloseTo(0);
      expect(ghostMotion(a, 9.9999).base.x).toBeCloseTo(ghostMotion(b, 10).ghost.x, 2);
      expect(ghostMotion(b, 10.5).base.x).toBeCloseTo(0);
    }
  });
  it('közelítésnél a távozó kép nő és elhalványul, a következő egy helyben áll', () => {
    const [a, b] = placeDissolves([clip(0, 10), clip(20, 30, { dissolve: { kind: 'zoom', length: 1 } })]);
    expect(ghostMotion(a, 9.5)).toMatchObject({ alpha: 0, base: { scale: 1 } });
    expect(ghostMotion(b, 10).alpha).toBeCloseTo(0.5);
    expect(ghostMotion(b, 10.5)).toMatchObject({ alpha: 0, base: { x: 0, scale: 1 } });
    expect(ghostMotion(b, 10.3).ghost.scale).toBeGreaterThan(ghostMotion(a, 9.8).base.scale);
    expect(b.base).toEqual({ sourceId: 'a', start: 20, speed: 1 });
  });
});
