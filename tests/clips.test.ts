import { describe, expect, it } from 'vitest';
import { placeSound } from '../src/audio/pcm';
import { repeats } from '../src/export/retime';
import { cropWindow, shortSize } from '../src/model/shorts';
import { clipLength, freeze, gainOf, isMuted, locate, removeRanges, setFreeze, setGain, split, toSegments, totalDuration } from '../src/model/timeline';
import { LOOKS, applyLook } from '../src/model/looks';
import { joinParts, placeInserts, type Insert } from '../src/model/inserts';
import { EMPTY_PROJECT, oneCamera, swapClip, twoCameras, type Project } from '../src/model/project';
import type { Clip, Source } from '../src/model/types';
import { MOST_TILT, WHOLE_VIEW, behindView, combine, isWhole, throughView, viewMatrix } from '../src/model/view';

const clip = (from: number, to: number, more: Partial<Clip> = {}): Clip => ({ id: `${from}`, sourceId: 'a', in: from, out: to, muted: false, ...more });

describe('kimerevítés', () => {
  it('a lejátszófejnél áll meg, és onnan megy tovább', () => {
    const clips = freeze([clip(0, 10)], 4, 3);
    expect(clips.map((c) => [c.in, c.out, clipLength(c)].map((v) => +v.toFixed(3)))).toEqual([[0, 4, 4], [4, 4.004, 3], [4, 10, 6]]);
    expect(totalDuration(clips)).toBeCloseTo(13);
    expect(isMuted(clips[1])).toBe(true);
    expect(locate(clips, 5.5)).toMatchObject({ index: 1 });
    expect(locate(clips, 8)!.sourceTime).toBeCloseTo(5);
    expect(clipLength(setFreeze(clips, 1, 5)[1])).toBeCloseTo(5);
    expect(toSegments(clips)).toHaveLength(3);
  });
  it('a darab szélén sem jön létre morzsa', () => {
    expect(freeze([clip(0, 10)], 0, 2).map((c) => !!c.freeze)).toEqual([true, false]);
    expect(freeze([clip(0, 10)], 10, 2).map((c) => !!c.freeze)).toEqual([false, true]);
  });
  it('a kocka folyamatosan ismétlődik', () => {
    const list = repeats({ offset: 1, duration: 2 });
    expect(list).toHaveLength(60);
    expect(list[59].offset + list[59].duration).toBeCloseTo(3);
  });
});

describe('hangerő darabonként', () => {
  it('vágás után is megmarad, és az eltérő hangerejű darabok nem olvadnak össze', () => {
    const clips = setGain(split([clip(0, 10)], 5), 1, 0.5);
    expect(clips.map(gainOf)).toEqual([1, 0.5]);
    expect(toSegments(clips).map((s) => s.gain)).toEqual([undefined, 0.5]);
    expect(removeRanges(clips, [{ from: 6, to: 7 }]).map(gainOf)).toEqual([1, 0.5, 0.5]);
    expect(toSegments(setGain(clips, null, 1))).toHaveLength(1);
    expect(setGain([clip(0, 1, { fixed: 'intro' }), clip(1, 2)], null, 2).map(gainOf)).toEqual([1, 2]);
  });
  it('a hang helyén is ott van', () => {
    expect(placeSound([clip(0, 1, { gain: 2 }), clip(1, 2), clip(2, 3, { gain: 0 })]).map((s) => s.gain)).toEqual([2, undefined, 0]);
  });
});

it('a kivágott kép arányai: 9:16, 4:5 és négyzet', () => {
  const source = (width: number, height: number) => ({ width, height }) as Source;
  expect([9 / 16, 4 / 5, 1].map((r) => shortSize(source(1920, 1080), r))).toEqual([{ width: 1080, height: 1920 }, { width: 1080, height: 1350 }, { width: 1080, height: 1080 }]);
  expect(shortSize(source(1280, 720), 4 / 5)).toEqual({ width: 720, height: 900 });
  expect(cropWindow(1920, 1080, 1).width).toBeCloseTo(0.5625);
  expect(cropWindow(1080, 1920, 1)).toEqual({ width: 1, height: 0.5625 });
});

describe('szintezés és körbevágás', () => {
  it('üres sarok sosem marad: a kimenet minden sarka a felvételen belülre esik', () => {
    for (const [width, height] of [[1920, 1080], [1080, 1920], [1000, 1000]]) {
      for (const tilt of [-MOST_TILT, -3, 0, 7.5, MOST_TILT]) {
        for (const [zoom, x, y] of [[1, 0.5, 0.5], [1, 0, 1], [2.5, 0.05, 0.9], [4, 1, 0]]) {
          for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
            const p = behindView({ tilt, zoom, x, y: y + 1e-9 }, u, v, width, height);
            for (const value of [p.x, p.y]) {
              expect(value).toBeGreaterThan(-1e-6);
              expect(value).toBeLessThan(1 + 1e-6);
            }
          }
        }
      }
    }
  });
  it('oda-vissza ugyanaz a pont, és a teljes kép változatlan', () => {
    const view = { tilt: 12, zoom: 1.7, x: 0.4, y: 0.6 };
    const there = throughView(view, 0.45, 0.5, 1920, 1080);
    const back = behindView(view, there.x, there.y, 1920, 1080);
    expect(back.x).toBeCloseTo(0.45);
    expect(back.y).toBeCloseTo(0.5);
    expect(isWhole(WHOLE_VIEW)).toBe(true);
    expect(throughView(undefined, 0.2, 0.3, 16, 9)).toEqual({ x: 0.2, y: 0.3 });
    const m = viewMatrix(WHOLE_VIEW, 1920, 1080);
    expect(combine(m, m)).toMatchObject({ a: 1, d: 1 });
  });
  it('kétszeres közelítésnél a kiválasztott pont középre kerül', () => {
    const p = throughView({ tilt: 0, zoom: 2, x: 0.3, y: 0.7 }, 0.3, 0.7, 1920, 1080);
    expect(p.x).toBeCloseTo(0.5);
    expect(p.y).toBeCloseTo(0.5);
  });
});

it('színstílusok: a szürke nagyjából szürke marad, a fekete-fehér tényleg az', () => {
  for (const look of LOOKS) {
    const grey = applyLook(look, [0.5, 0.5, 0.5]);
    expect(Math.max(...grey) - Math.min(...grey)).toBeLessThan(0.12);
    expect(grey[1]).toBeGreaterThan(0.4);
    expect(grey[1]).toBeLessThan(0.6);
  }
  const [r, g, b] = applyLook(LOOKS.find((l) => l.id === 'mono')!, [0.9, 0.2, 0.1]);
  expect(r).toBeCloseTo(g);
  expect(g).toBeCloseTo(b);
});

it('egy darab cseréje: ami rajta van, vele megy, ami máshol, az marad', () => {
  const clip = (id: string, from: number, to: number): Clip => ({ id, sourceId: 'a', in: from, out: to, muted: false });
  const look = { style: 'big' as const, text: 'x', sub: '', color: '#fff', length: 3 };
  const project: Project = {
    ...EMPTY_PROJECT, clips: [clip('1', 0, 5), { ...clip('2', 10, 20), speed: 2, gain: 0.5 }],
    titles: [{ id: 't1', sourceId: 'a', time: 2, ...look }, { id: 't2', sourceId: 'a', time: 12, ...look }],
    covers: [{ id: 'c', sourceId: 'a', time: 11, length: 2, shape: 'round', fill: 'blur', size: 0.1, points: [{ sourceId: 'a', time: 11, x: 0.2, y: 0.2 }, { sourceId: 'a', time: 13, x: 0.6, y: 0.2 }] }],
  };
  const next = swapClip(project, '2', { id: 'új', duration: 10.02 }, (time, x, y) => ({ x: x + (time - 11) / 10, y }));
  expect(next.clips).toEqual([clip('1', 0, 5), { ...clip('2', 0, 10), sourceId: 'új', speed: 2, gain: 0.5 }]);
  expect(next.titles.map(({ sourceId, time }) => [sourceId, time])).toEqual([['a', 2], ['új', 2]]);
  const [cover] = next.covers;
  expect([cover.sourceId, cover.time]).toEqual(['új', 1]);
  // A köztes helyek is az elmozdított képhez igazodnak.
  const middle = cover.points.find((p) => Math.abs(p.time - 2) < 1e-6)!;
  expect(middle.sourceId).toBe('új');
  expect(middle.x).toBeCloseTo(0.4 + 0.1);
  expect(cover.points[cover.points.length - 1].x).toBeCloseTo(0.8);
});

describe('két kamera', () => {
  const look = { style: 'big' as const, text: 'x', sub: '', color: '#fff', length: 1 };
  const camera = { id: 'b', duration: 30, offset: -2 }; // két másodperccel később kezdett felvenni
  const project: Project = {
    ...EMPTY_PROJECT, clips: [clip(0, 10), clip(20, 40, { speed: 2 })],
    titles: [{ id: 't', sourceId: 'a', time: 5, ...look }, { id: 'u', sourceId: 'a', time: 1, ...look }],
    transcript: { words: [{ sourceId: 'a', text: 'szia', from: 5, to: 5.5, sure: 1 }], heard: [{ sourceId: 'a', from: 0, to: 40 }] },
  };
  const parts = (p: Project) => p.clips.map((c) => [c.sourceId, +c.in.toFixed(2), +c.out.toFixed(2)]);
  it('a megadott részeken a másik képe látszik, ugyanabban a pillanatban, az első hangjával', () => {
    const next = twoCameras(project, 'a', camera, [{ from: 4, to: 7 }, { from: 12, to: 14 }]);
    expect(parts(next)).toEqual([['a', 0, 4], ['b', 2, 5], ['a', 7, 10], ['a', 20, 24], ['b', 22, 26], ['a', 28, 40]]);
    expect(next.clips.map((c) => !!c.follows)).toEqual([false, true, true, false, true, true]);
    expect(totalDuration(next.clips)).toBeCloseTo(totalDuration(project.clips));
    expect(next.dubs.b).toEqual({ mediaId: 'a', offset: 2, camera: { of: 'a', offset: -2 } });
    expect(next.titles.map(({ sourceId, time }) => [sourceId, time])).toEqual([['b', 3], ['a', 1]]); // a cím a jelenettel marad
    expect(next.transcript.words.filter((w) => w.sourceId === 'b')).toEqual([{ sourceId: 'b', text: 'szia', from: 3, to: 3.5, sure: 1 }]);
  });
  it('ahol a másik nem vett fel, ott az első marad, és minden visszaállítható', () => {
    const next = twoCameras(project, 'a', camera, [{ from: 0, to: 20 }]);
    expect(parts(next)).toEqual([['a', 0, 2], ['b', 0, 8], ['b', 18, 30], ['a', 32, 40]]);
    const back = oneCamera(next, 'a', camera);
    expect(parts(back)).toEqual(parts(project));
    expect(back.titles).toEqual(project.titles);
  });
  it('a külön mikrofon hangja a másik képhez is jó helyre kerül', () => {
    const next = twoCameras({ ...project, dubs: { a: { mediaId: 'mik', offset: 0.5 } } }, 'a', camera, [{ from: 4, to: 7 }]);
    expect(next.dubs.b).toMatchObject({ mediaId: 'mik', offset: 2.5 });
  });
});

describe('a képernyőhöz kötött kamera', () => {
  const camera: Insert = { id: 'k', sourceId: 'a', time: 1, length: 20, mediaId: 'cam', start: 0.2, place: 'bottom-right', sound: false, linked: true };
  it('vágás, csere és gyorsítás után is a hozzá tartozó pillanatot mutatja', () => {
    const clips = [clip(10, 14, { speed: 2 }), clip(0, 3)];
    const placed = placeInserts([camera], clips).map(({ from, to, speed, insert }) => [from, to, +insert.start.toFixed(2), speed ?? 1]);
    expect(placed).toEqual([[0, 2, 9.2, 2], [3, 5, 0.2, 1]]);
  });
  it('az idősávon egyben látszik, ahol folyamatos', () => {
    const placed = placeInserts([camera], [clip(2, 5), clip(8, 10), clip(30, 32), clip(3, 6)]);
    expect(placed).toHaveLength(3);
    expect(joinParts(placed).map(({ from, to }) => [from, to])).toEqual([[0, 5], [7, 10]]);
  });
  it('az átalakított darabbal is vele megy', () => {
    const project: Project = { ...EMPTY_PROJECT, clips: [clip(0, 4), clip(6, 12)], inserts: [camera] };
    const next = swapClip(project, '6', { id: 'új', duration: 6 });
    const placed = placeInserts(next.inserts, next.clips).map(({ from, to, insert }) => [from, to, +insert.start.toFixed(2)]);
    expect(placed).toEqual([[1, 4, 0.2], [4, 10, 5.2]]);
  });
});
