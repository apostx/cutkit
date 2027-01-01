import { describe, expect, it } from 'vitest';
import { placeCovers, type Cover } from '../src/model/covers';
import { compilePath, pathAt, setPoint, shiftPath, type PathPoint } from '../src/model/path';
import { cropAt } from '../src/model/shorts';
import { removeRanges, setSpeed } from '../src/model/timeline';
import type { Clip } from '../src/model/types';
import { coverPlanes } from '../src/picture/covers';

const clips: Clip[] = [{ id: 'a', sourceId: 'a', in: 0, out: 20, muted: false }];
const point = (time: number, x: number, y = 0.5): PathPoint => ({ sourceId: 'a', time, x, y });
const at = (points: PathPoint[], list: Clip[], time: number) => pathAt(compilePath(points, list), time)!.x;

describe('kézzel megadott út', () => {
  const points = [point(12, 0.8), point(4, 0.2)];
  it('a pontok között egyenletesen halad, előttük és utánuk áll', () => {
    expect([0, 4, 8, 12, 19].map((t) => at(points, clips, t))).toEqual([0.2, 0.2, 0.5, 0.8, 0.8].map((v) => expect.closeTo(v)));
  });
  it('gyorsítás után is ugyanott jár a jelenetben', () => {
    expect(at(points, setSpeed(clips, 0, 2), 4)).toBeCloseTo(0.5);
  });
  it('vágásnál ugrik, nem csúszik át, pont nélküli jelenetben az előző helyen marad', () => {
    const cut = removeRanges(clips, [{ from: 6, to: 11 }]); // 0–6 és 11–20
    expect(at(points, cut, 5.9)).toBe(0.2);
    expect(at(points, cut, 6.1)).toBe(0.8);
    expect(at([point(4, 0.2)], cut, 10)).toBe(0.2);
    expect(at([point(12, 0.8)], cut, 1)).toBe(0.8);
  });
  it('ugyanannál a pillanatnál a pont helyére lép, részletnél eltolódik', () => {
    expect(setPoint(points, point(4.1, 0.6))).toHaveLength(2);
    expect(setPoint(points, point(6, 0.6))).toHaveLength(3);
    expect(pathAt(shiftPath(compilePath(points, clips), 4), 4)!.x).toBeCloseTo(0.5);
    expect(pathAt([], 1)).toBeNull();
  });
  it('a Shorts kerete a képen belül marad', () => {
    expect(cropAt({ x: 0.5 }, 0, 0.3)).toBeCloseTo(0.5);
    expect(cropAt({ x: 0.5, path: compilePath([point(0, 0)], clips) }, 3, 0.3)).toBe(0);
  });
});

it('a kitakarás a jelenettel együtt tűnik el', () => {
  const cover: Cover = { id: 'c', sourceId: 'a', time: 5, length: 4, shape: 'round', fill: 'blur', size: 0.2, points: [point(5, 0.3)] };
  expect(placeCovers([cover], clips)).toMatchObject([{ from: 5, to: 9 }]);
  expect(placeCovers([cover], removeRanges(clips, [{ from: 4, to: 10 }]))).toEqual([]);
  expect(placeCovers([{ ...cover, points: [] }], clips)).toEqual([]);
});

describe('kitakarás a videó színsíkjain', () => {
  const [W, H] = [96, 64];
  const layout = [{ offset: 0, stride: W }, { offset: W * H, stride: W / 2 }, { offset: W * H * 1.25, stride: W / 2 }];
  const noise = () => Uint8Array.from({ length: W * H * 1.5 }, (_, i) => 30 + ((i * 7919) % 200));
  const run = (shape: 'round' | 'square', fill: 'blur' | 'black', turn = 0) => {
    const [before, data] = [noise(), noise()];
    coverPlanes(data, layout, 'I420', [{ x: 10, y: 20, width: 24, height: 12, shape, fill }], { width: W, height: H, turn, fullRange: false });
    return { before, data, changed: (x: number, y: number) => data[y * W + x] !== before[y * W + x] };
  };
  it('csak a területen belül változtat', () => {
    const { before, data } = run('square', 'black');
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const inside = x >= 10 && x < 34 && y >= 20 && y < 32;
      expect(data[y * W + x]).toBe(inside ? 16 : before[y * W + x]);
    }
    expect(data.subarray(W * H).filter((v, i) => v !== before[W * H + i]).length).toBeLessThanOrEqual(2 * 12 * 6);
  });
  it('elmosva az eredeti minta eltűnik, kerek alaknál a sarok érintetlen', () => {
    const { data, changed } = run('round', 'blur');
    const row = [...data.subarray(26 * W + 14, 26 * W + 30)];
    row.slice(1).forEach((v, i) => expect(Math.abs(v - row[i])).toBeLessThan(25)); // az eredetiben 120-as ugrások vannak
    expect(changed(10, 20)).toBe(false);
  });
  it.each([90, 180, 270])('%d fokkal elforgatva tárolt képen is a látott helyen takar', (turn) => {
    const { data } = run('square', 'black', turn);
    const shown = (x: number, y: number) => {
      const [sx, sy] = turn === 90 ? [y, H - 1 - x] : turn === 180 ? [W - 1 - x, H - 1 - y] : [W - 1 - y, x];
      return data[sy * W + sx];
    };
    expect([shown(10, 20), shown(33, 31), shown(20, 25)]).toEqual([16, 16, 16]);
    expect([shown(9, 20), shown(34, 31), shown(20, 32)].every((v) => v !== 16)).toBe(true);
  });
});
