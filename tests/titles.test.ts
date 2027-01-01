import { describe, expect, it } from 'vitest';
import { removeRanges, setSpeed } from '../src/model/timeline';
import { growth, placeTitles, sliceTitles, splitPainted, titleAt, titleMotion, type Title } from '../src/model/titles';
import type { Clip, Segment } from '../src/model/types';
import { parseChart } from '../src/model/chart';
import { TitleBurner, turnRaster } from '../src/picture/burn';
import type { TitleRaster } from '../src/picture/titles';

const clip = (sourceId: string, from: number, to: number): Clip => ({ id: `${sourceId}${from}`, sourceId, in: from, out: to, muted: false });
const look = { style: 'name' as const, text: 'Anna', sub: '', color: '#ff0000' };
const title = (time: number, more: Partial<Title> = {}): Title => ({ ...look, id: `t${time}`, sourceId: 'a', time, length: 5, ...more });
const spans = (titles: Title[], clips: Clip[]) => placeTitles(titles, clips).map(({ from, to, title: t }) => [t.id, from, to]);

describe('diagram', () => {
  const rows = (text: string) => parseChart(text).rows.map(({ label, value, shown }) => [label, value, shown]);
  it('a sor végén lévő szám az érték, magyar írásmóddal is', () => {
    expect(rows('Január 120\n\nFebruár: 180 db\nMárcius 1 250 000 Ft\n2024 35,5%\nA 3. hét 15\nHőmérséklet −4 °C')).toEqual([
      ['Január', 120, '120'], ['Február', 180, '180\u00a0db'], ['Március', 1_250_000, '1 250 000\u00a0Ft'], ['2024', 35.5, '35,5%'], ['A 3. hét', 15, '15'], ['Hőmérséklet', -4, '−4°C'],
    ]);
  });
  it('a szám nélküli sort megmutatja', () => expect(parseChart('Alma 3\nKörte')).toMatchObject({ rows: [{ label: 'Alma' }], bad: ['Körte'] }));
  it('az oszlop alulról, a sáv balról tolódik elő, a vonal balról látszik', () => {
    const length = 1;
    expect(growth({ way: 'up', length }, 0)).toEqual({ x: 0, y: 1, visible: 1 });
    expect(growth({ way: 'right', length }, 0)).toEqual({ x: -1, y: 0, visible: 1 });
    expect(growth({ way: 'reveal', length }, 0)).toEqual({ x: 0, y: 0, visible: 0 });
    expect(growth({ way: 'up', length }, 0.5)!.y).toBeCloseTo(0.125);
    expect(growth({ way: 'up', length }, 1)).toBeNull();
    expect(growth(undefined, 0)).toBeNull();
  });
});

describe('címek helye', () => {
  it('a saját helyre tett cím nem váltja le a többit', () => {
    const spot = { x: 0.5, y: 0.2, scale: 1 };
    expect(spans([title(1), title(3)], [clip('a', 0, 60)])).toEqual([['t1', 1, 3], ['t3', 3, 8]]);
    expect(spans([title(1), title(3, { spot })], [clip('a', 0, 60)])).toEqual([['t1', 1, 6], ['t3', 3, 8]]);
  });

  const clips = [clip('a', 0, 60), clip('b', 0, 30)];

  it('a lejátszófejhez kerül, a videó végén elég idővel', () => {
    expect(titleAt(clips, 12, look, 5)).toMatchObject({ sourceId: 'a', time: 12 });
    expect(titleAt(clips, 89.9, look, 5)).toMatchObject({ sourceId: 'b', time: 25 });
    expect(titleAt(clips, 65, look, 5)).toMatchObject({ sourceId: 'b', time: 5 });
  });

  it('vágás és gyorsítás után is a jelenetnél marad', () => {
    expect(spans([title(20)], clips)).toEqual([['t20', 20, 25]]);
    expect(spans([title(20)], removeRanges(clips, [{ from: 5, to: 15 }]))).toEqual([['t20', 10, 15]]);
    expect(spans([title(20)], setSpeed(clips, 0, 2))).toEqual([['t20', 10, 15]]);
    // Ha csak az eleje esett ki, a megmaradt résznél jelenik meg; ha a teljes jelenete, akkor sehol.
    expect(spans([title(20)], removeRanges(clips, [{ from: 18, to: 22 }]))).toEqual([['t20', 18, 23]]);
    expect(spans([title(20)], removeRanges(clips, [{ from: 18, to: 40 }]))).toEqual([]);
    expect(spans([title(20)], [clips[1]])).toEqual([]);
  });

  it('egy helyen egyszerre egy szöveg van, de névtábla és nagy cím lehet együtt', () => {
    expect(spans([title(12), title(10)], clips)).toEqual([['t10', 10, 12], ['t12', 12, 17]]);
    expect(spans([title(10), title(12, { style: 'big' })], clips)).toEqual([['t10', 10, 15], ['t12', 12, 17]]);
    expect(spans([title(10), title(10.1)], clips)).toEqual([['t10.1', 10.1, 15.1]]);
  });

  it('Shortsba csak a rá eső címek kerülnek', () => {
    const placed = placeTitles([title(10), title(30)], clips);
    expect(sliceTitles(placed, 12, 25).map(({ from, to }) => [from, to])).toEqual([[-2, 3]]);
    expect(sliceTitles(placed, 14.9, 30.1)).toEqual([]);
  });

  it('beúszik és eltűnik', () => {
    const range = { from: 2, to: 7 };
    expect(titleMotion(range, 1.99)).toBeNull();
    expect(titleMotion(range, 7)).toBeNull();
    expect(titleMotion(range, 4)).toEqual({ alpha: 1, drop: 0 });
    expect(titleMotion(range, 2.1)!.alpha).toBeLessThan(0.5);
    expect(titleMotion(range, 2.1)!.drop).toBeGreaterThan(0);
    expect(titleMotion(range, 6.95)!.alpha).toBeLessThan(0.2);
  });
});

describe('csak a cím alatti rész kódolódik újra', () => {
  const seg = (from: number, to: number, more: Partial<Segment> = {}): Segment => ({ sourceId: 'a', in: from, out: to, muted: false, ...more });
  const run = (segments: Segment[], ...ranges: [number, number][]) =>
    splitPainted(segments, ranges.map(([from, to]) => ({ from, to }))).map((s) => [s.in, s.out, !!s.painted]);

  it('a szakaszt a cím határain bontja', () => {
    expect(run([seg(100, 160)], [10, 15], [30, 35])).toEqual([[100, 110, false], [110, 115, true], [115, 130, false], [130, 135, true], [135, 160, false]]);
    expect(run([seg(0, 10), seg(50, 60)], [8, 13])).toEqual([[0, 8, false], [8, 10, true], [50, 53, true], [53, 60, false]]);
  });
  it('nem hagy kockányi maradékot, és a fedő címeket összevonja', () => {
    expect(run([seg(0, 10)], [0.02, 9.98])).toEqual([[0, 10, true]]);
    expect(run([seg(0, 10)], [2, 5], [4, 7])).toEqual([[0, 2, false], [2, 5, true], [5, 7, true], [7, 10, false]]);
    expect(run([seg(0, 10)])).toEqual([[0, 10, false]]);
  });
  it('a gyorsított darab egyben marad', () => {
    expect(run([seg(0, 40, { speed: 4 }), seg(40, 50)], [2, 5])).toEqual([[0, 40, true], [40, 50, false]]);
  });
});

describe('szöveg a videó színformátumában', () => {
  const [W, H] = [64, 48];
  /** 8×4-es piros téglalap, a bal felső képpontja fehér, a jobb fele félig átlátszó. */
  const raster: TitleRaster = { from: 0, to: 10, still: false, x: 10, y: 20, width: 8, height: 4, data: new Uint8ClampedArray(8 * 4 * 4) };
  for (let i = 0; i < 32; i++) raster.data.set([255, 0, 0, i % 8 < 4 ? 255 : 128], i * 4);
  raster.data.set([255, 255, 255, 255], 0);
  const colors = { matrix: 'bt709', primaries: 'bt709', transfer: 'bt709', fullRange: false } as const;

  const burn = (format: 'I420' | 'NV12', turn = 0, opacity = 1) => {
    const data = new Uint8Array(W * H * 1.5).fill(100, 0, W * H).fill(128, W * H);
    const layout = format === 'NV12' ? [{ offset: 0, stride: W }, { offset: W * H, stride: W }]
      : [{ offset: 0, stride: W }, { offset: W * H, stride: W / 2 }, { offset: W * H * 1.25, stride: W / 2 }];
    const burner = new TitleBurner([raster], colors, W, H, turn);
    burner.blend(data, layout, format, burner['layers'][0], opacity, 0);
    const chroma = (x: number, y: number) => {
      const at = (y >> 1) * (W / 2) + (x >> 1);
      return format === 'NV12' ? [data[W * H + at * 2], data[W * H + at * 2 + 1]] : [data[W * H + at], data[W * H * 1.25 + at]];
    };
    return { data, luma: (x: number, y: number) => data[y * W + x], chroma };
  };
  const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(1);

  it.each(['I420', 'NV12'] as const)('%s: a szöveg a szabvány szerinti színű, mellette semmi sem változik', (format) => {
    const { data, luma, chroma } = burn(format);
    near(luma(12, 21), 63); // tiszta piros BT.709-ben: 63, 102, 240
    near(chroma(12, 22)[0], 102);
    near(chroma(12, 22)[1], 240);
    near(luma(10, 20), 235);
    near(luma(16, 21), (63 + 100) / 2);
    near(chroma(16, 22)[1], (240 + 128) / 2);
    let changed = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (data[y * W + x] !== 100) changed++;
    expect(changed).toBe(32);
    expect(data.subarray(W * H).filter((v) => v !== 128)).toHaveLength(16);
  });

  it('beúszáskor arányosan halványabb', () => {
    near(burn('I420', 0, 0.5).luma(12, 21), (63 + 100) / 2);
  });

  it.each([90, 180, 270])('%d fokkal elforgatva tárolt videón lejátszáskor a helyén, egyenesen áll', (turn) => {
    // A 64×48-as tárolt kép lejátszva 48×64-es, ha oldalra van fordítva.
    const { data } = burn('I420', turn);
    const [w, h] = turn === 180 ? [W, H] : [H, W];
    /** A lejátszó forgatása: az óramutató járása szerint `turn` fokkal. */
    const shown = (x: number, y: number) => {
      const [sx, sy] = turn === 90 ? [y, H - 1 - x] : turn === 180 ? [W - 1 - x, H - 1 - y] : [W - 1 - y, x];
      return data[sy * W + sx];
    };
    near(shown(10, 20), 235);
    near(shown(11, 20), 63);
    near(shown(13, 23), 63);
    near(shown(17, 23), (63 + 100) / 2);
    let changed = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (shown(x, y) !== 100) changed++;
    expect(changed).toBe(32);
  });

  it('négy negyedfordulat visszaadja az eredetit', () => {
    let turned = raster;
    for (const [w, h] of [[W, H], [H, W], [W, H], [H, W]]) turned = turnRaster(turned, 90, w, h);
    expect([turned.x, turned.y, turned.width, turned.height]).toEqual([10, 20, 8, 4]);
    expect(turned.data).toEqual(raster.data);
  });

  it('kinövés közben a réteg a saját helyén belül tolódik, elforgatott felvételnél is ugyanúgy', () => {
    /** A lejátszott képen mely képpontokhoz nyúl; a tárolt kép `turn` fokkal van elforgatva. */
    const touched = (turn: number, grown: ReturnType<typeof growth>) => {
      const [w, h] = turn % 180 ? [H, W] : [W, H];
      const data = new Uint8Array(W * H * 1.5).fill(128);
      data.fill(100, 0, W * H);
      const placed = { ...raster, x: 4, y: 6 };
      const burner = new TitleBurner([{ ...placed, data: new Uint8ClampedArray(placed.data.length).fill(255) }], colors, W, H, turn);
      burner.blend(data, [{ offset: 0, stride: W }, { offset: W * H, stride: W / 2 }, { offset: W * H * 1.25, stride: W / 2 }], 'I420', burner['layers'][0], 1, 0, grown);
      const rows: number[][] = [];
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (data[y * W + x] !== 100) rows.push(turn === 90 ? [H - 1 - y, x] : turn === 180 ? [W - 1 - x, H - 1 - y] : turn === 270 ? [y, W - 1 - x] : [x, y]);
      expect(rows.every(([x, y]) => x < w && y < h)).toBe(true);
      return rows.length ? [Math.min(...rows.map((r) => r[0])), Math.min(...rows.map((r) => r[1])), Math.max(...rows.map((r) => r[0])) + 1, Math.max(...rows.map((r) => r[1])) + 1] : null;
    };
    for (const turn of [0, 90, 180, 270]) {
      expect(touched(turn, null)).toEqual([4, 6, 12, 10]);
      expect(touched(turn, { x: 0, y: 0.5, visible: 1 })).toEqual([4, 8, 12, 10]);
      expect(touched(turn, { x: -0.5, y: 0, visible: 1 })).toEqual([4, 6, 8, 10]);
      expect(touched(turn, { x: 0, y: 0, visible: 0.25 })).toEqual([4, 6, 6, 10]);
      expect(touched(turn, { x: 0, y: 1, visible: 1 })).toBeNull();
    }
  });
});
