import { describe, expect, it } from 'vitest';
import { sourceClock } from '../src/export/smooth';
import { EMPTY_PROJECT, swapClip } from '../src/model/project';
import { agreement, denseFlow, pyramidOf } from '../src/picture/flow';
import type { Gray } from '../src/picture/follow';

const [W, H] = [160, 90];
/** Folytonos, változatos mintázat, tetszőleges eltolással és `seed` szerinti rajzolattal. */
const scene = (dx: number, dy: number, seed = 0): Gray => ({
  width: W, height: H,
  data: Float32Array.from({ length: W * H }, (_, i) => {
    const [x, y] = [(i % W) - dx, Math.floor(i / W) - dy];
    return 128 + 40 * Math.sin(x * 0.21 + seed) * Math.cos(y * 0.17 + 2 * seed) + 30 * Math.sin(x * 0.07 - y * 0.11 + seed) + 25 * Math.cos(x * 0.33 + y * 0.29 - seed);
  }),
});
const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1];
const typical = (flow: Float32Array) => [0, 1].map((c) => median(Array.from({ length: W * H }, (_, i) => flow[2 * i + c])));

describe('képmozgás két kocka között', () => {
  const still = pyramidOf(scene(0, 0));
  it.each([[0, 0], [1.5, -0.5], [6, 3], [-14, 5]])('megtalálja az eltolást: %d, %d', (dx, dy) => {
    const moved = pyramidOf(scene(dx, dy));
    const [there, back] = [denseFlow(still, moved), denseFlow(moved, still)];
    typical(there).forEach((v, i) => expect(Math.abs(v - [dx, dy][i])).toBeLessThan(0.15));
    typical(back).forEach((v, i) => expect(Math.abs(v + [dx, dy][i])).toBeLessThan(0.15));
    expect(agreement(there, back, W, H)).toBeGreaterThan(0.85);
  });
  it('a fényerő változása nem mozgás', () => {
    const brighter = scene(2, 1);
    brighter.data = brighter.data.map((v) => v + 25);
    typical(denseFlow(still, pyramidOf(brighter))).forEach((v, i) => expect(Math.abs(v - [2, 1][i])).toBeLessThan(0.2));
  });
  it('jelenetváltásnál az oda-vissza út nem zár', () => {
    const noise = (seed: number): Gray => {
      let now = seed;
      const coarse = Array.from({ length: 41 * 24 }, () => (now = (now * 16807) % 2147483647) % 256);
      return { width: W, height: H, data: Float32Array.from({ length: W * H }, (_, i) => coarse[Math.floor(Math.floor(i / W) / 4) * 41 + Math.floor((i % W) / 4)]) };
    };
    const [a, b] = [pyramidOf(noise(7)), pyramidOf(noise(991))];
    expect(agreement(denseFlow(a, b), denseFlow(b, a), W, H)).toBeLessThan(0.3);
  });
});

describe('sima lassítás ideje', () => {
  it('állandó tempónál arányos, fokozatosnál a közepén lassú', () => {
    const even = sourceClock({ speed: 0.25 }, 2);
    expect([even.total, even.at(4)]).toEqual([8, 1]);
    const warp = sourceClock({ warp: 'slow-middle' }, 6);
    expect(warp.at(0)).toBeCloseTo(0);
    expect(warp.at(warp.total)).toBeCloseTo(6);
    const speed = (t: number) => (warp.at(t + 0.01) - warp.at(t)) / 0.01;
    expect(speed(0.1)).toBeCloseTo(1, 1);
    expect(speed(warp.total / 2)).toBeCloseTo(1 / 3, 1);
  });
  it('a darabon lévő cím a lassított másolatban is a pillanatánál marad', () => {
    const clip = { id: 'c', sourceId: 'a', in: 10, out: 12, muted: false };
    const project = { ...EMPTY_PROJECT, clips: [clip], titles: [{ id: 't', sourceId: 'a', time: 11 }, { id: 'u', sourceId: 'a', time: 30 }] as never };
    const next = swapClip(project, 'c', { id: 'lassu', duration: 8 }, undefined, (since) => since * 4);
    expect(next.clips[0]).toMatchObject({ sourceId: 'lassu', in: 0, out: 8 });
    expect(next.titles.map(({ sourceId, time }) => [sourceId, time])).toEqual([['lassu', 4], ['a', 30]]);
  });
});
