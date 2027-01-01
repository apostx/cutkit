import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import * as ort from 'onnxruntime-web';
import { describe, expect, it } from 'vitest';
import { FaceDetector, FaceMatcher, faceChip, likeness, searchSize, type Face } from '../src/faces/detector';
import { assign, type Candidate, type Known } from '../src/faces/people';
import { Tracker, coverSize, pointAt, roomy, simplify, withEnds, type FacePoint } from '../src/faces/track';
import { coverBox, type PlacedCover } from '../src/model/covers';
import { NO_FACES, coverFaces, faceAt, followFaces, peopleIn, uncovered, type FaceMap } from '../src/model/faces';
import { pathAt } from '../src/model/path';
import { cropAround } from '../src/model/shorts';
import type { Clip } from '../src/model/types';
import { coverPlanes, coversAt } from '../src/picture/covers';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
/** Egy képkocka RGBA képpontjai, átméretezve. */
const pixels = (file: string, frame: number, width: number, height: number) => execFileSync('ffmpeg', [
  '-v', 'error', '-i', new URL(`./fixtures/${file}`, import.meta.url).pathname, '-vf', `select=eq(n\\,${frame}),scale=${width}:${height}:flags=area`, '-frames:v', '1', '-pix_fmt', 'rgba', '-f', 'rawvideo', '-',
], { maxBuffer: 1e8 });

const clip = (from: number, to: number, more: Partial<Clip> = {}): Clip => ({ id: `${from}`, sourceId: 'a', in: from, out: to, muted: false, ...more });
const face = (x: number, y = 0.5, width = 0.1, score = 0.9): Face => ({ x, y, width, height: width * 1.8, score, marks: [] });
const times = (from: number, to: number) => Array.from({ length: Math.round((to - from) * 8) + 1 }, (_, i) => from + i / 8);

describe('követés', () => {
  const run = (frames: (time: number) => Face[], to = 6) => {
    const tracker = new Tracker(16 / 9);
    for (const t of times(0, to)) tracker.add(t, frames(t));
    return tracker.finish().map(({ points }) => points);
  };

  it('két egymás mellett elhaladó arcot nem cserél fel', () => {
    const paths = run((t) => [face(0.1 + t * 0.13, 0.4), face(0.9 - t * 0.13, 0.55)]);
    expect(paths).toHaveLength(2);
    for (const p of paths) expect(Math.abs(p[p.length - 1].x - p[0].x)).toBeCloseTo(0.78, 1);
  });
  it('rövid eltűnés és bizonytalan találat nem szakítja meg, a felvillanás nem számít', () => {
    expect(run((t) => (t > 2 && t < 2.7 ? [] : [face(0.5, 0.5, 0.1, t > 3 ? 0.4 : 0.9)]))).toHaveLength(1);
    expect(run((t) => (t === 3 ? [face(0.5)] : []))).toEqual([]);
    expect(run(() => [face(0.5, 0.5, 0.1, 0.5)])).toEqual([]); // sosem volt biztos benne (pl. tarkó)
  });
  it('a közeledő arcot az első bizonytalan találatig visszafelé is megtalálja', () => {
    const [path] = run((t) => [face(0.5, 0.5, 0.03 + t * 0.02, t < 2 ? 0.4 : 0.9)]);
    expect(path[0].time).toBe(0);
  });
  it('kevesebb ponttal is ugyanott jár', () => {
    const points = times(0, 10).map((time): FacePoint => ({ time, x: 0.5 + 0.3 * Math.sin(time), y: 0.5, width: 0.1, height: 0.18 }));
    const few = simplify(points);
    expect(few.length).toBeLessThan(points.length / 2);
    for (const p of points) expect(Math.abs(pointAt(few, p.time).x - p.x)).toBeLessThan(0.1 * 0.0601);
  });
});

describe('kitakarás', () => {
  const ratio = 16 / 9;
  const walk = times(2, 8).map((time): FacePoint => ({ time, x: 0.1 + (time - 2) * 0.12, y: 0.4, width: 0.05 + time * 0.01, height: (0.05 + time * 0.01) * 2.2 }));
  const map: FaceMap = {
    tracks: [{ sourceId: 'a', person: 'én', from: 2, to: 8, points: simplify(roomy(walk)) }, { sourceId: 'a', person: 'más', from: 0, to: 20, points: [{ time: 0, x: 0.9, y: 0.5, width: 0.1, height: 0.2 }] }],
    people: [{ id: 'én', picture: '' }, { id: 'más', picture: '' }], seen: [{ sourceId: 'a', from: 0, to: 20 }],
  };

  it('az egész arcot fedi, mozgás közben is, vágás és gyorsítás után is', () => {
    const clips = [clip(0, 3), clip(4, 12, { speed: 2 })];
    const covers = coverFaces(map, clips, { fill: 'blur', keep: ['más'] }, () => ratio);
    for (const p of walk) {
      if (p.time >= 3 && p.time < 4) continue;
      const at = p.time < 3 ? p.time : 3 + (p.time - 4) / 2;
      const cover = covers.find((c) => at >= c.from && at < c.to)!;
      const spot = pathAt(cover.path, at)!;
      const box = coverBox({ shape: 'round', fill: 'blur', size: spot.size! }, spot, 1600, 900);
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const u = ((p.x + (dx * p.width) / 2) * 1600 - box.x - box.width / 2) / (box.width / 2);
        const v = ((p.y + (dy * p.height) / 2) * 900 - box.y - box.height / 2) / (box.height / 2);
        expect(u * u + v * v).toBeLessThanOrEqual(1.0001);
      }
    }
  });
  it('mindenkit takar, kivéve akit meg kell hagyni; az új arcokat is', () => {
    const count = (keep: string[]) => coverFaces(map, [clip(0, 20)], { fill: 'black', keep }, () => ratio).length;
    expect([count([]), count(['én']), count(['én', 'más'])]).toEqual([2, 1, 0]);
  });
  it('az arc megjelenése előtt és eltűnése után is takar egy kicsit, a lendületével', () => {
    const ends = withEnds(walk);
    expect([ends[0].time, ends[ends.length - 1].time]).toEqual([1.5, 8.5]);
    expect(ends[ends.length - 1].x).toBeGreaterThan(walk[walk.length - 1].x + 0.02);
  });
  it('tudja, mi maradt át nem nézve, és ki hol van', () => {
    expect(uncovered([clip(10, 30)], map.seen, 0.25).map((s) => [s.in, s.out])).toEqual([[20, 30]]);
    expect(faceAt(map, 'a', 2, 0.1, 0.4)).toBe('én');
    expect(faceAt(map, 'a', 2, 0.5, 0.5)).toBeNull();
    expect(faceAt(map, 'b', 2, 0.1, 0.4)).toBeNull();
    expect(peopleIn(map, [clip(0, 3), clip(7, 12)]).map(({ id, seconds }) => [id, seconds])).toEqual([['más', 8], ['én', 2]]);
    expect(coverSize({ width: 0.1, height: 0.2 }, ratio)).toBeCloseTo(0.15);
  });
});

it('gyors mentésnél az elmosás egyszínű képen nem hagy csíkot, semmilyen méretnél', () => {
  const [width, height] = [320, 180];
  const layout = [{ offset: 0, stride: width }, { offset: width * height, stride: width / 2 }, { offset: (width * height * 5) / 4, stride: width / 2 }];
  for (let size = 0.01; size < 0.6; size += 0.0037) {
    for (const [x, y] of [[0.5, 0.5], [0.013, 0.97]]) {
      const data = new Uint8Array((width * height * 3) / 2).fill(120);
      const cover: PlacedCover = { id: '', shape: 'round', fill: 'blur', size, from: 0, to: 1, path: [{ from: 0, to: 1, points: [{ at: 0, x, y }] }] };
      coverPlanes(data, layout, 'I420', coversAt([cover], 0, width, height), { width, height, turn: 0, fullRange: false });
      expect(data.every((v) => v === 120)).toBe(true);
    }
  }
});

describe('ki kicsoda', () => {
  /** Egységvektor egy ember irányában, kis eltéréssel. */
  const print = (person: number, noise = 0) => {
    const v = Float32Array.from({ length: 8 }, (_, i) => (i === person ? 1 : 0) + noise * Math.sin(i * 7 + person));
    return v.map((x) => x / Math.hypot(...v));
  };
  const seen = (person: number, from: number, to: number, noise = 0.1, pixels = 80): Candidate => ({ points: [from, to].map((time) => ({ time, x: 0, y: 0, width: 0.1, height: 0.1 })), prints: [print(person, noise)], pixels });

  it('több új embernél is mindenki a saját jelét kapja, és később is felismeri őket', () => {
    const known: Known[] = [];
    const first = assign(known, [seen(0, 0, 5), seen(1, 0, 5), seen(2, 6, 9), seen(3, 10, 12)]);
    expect(new Set(first).size).toBe(4);
    expect(known.map(({ id }) => id)).toEqual(first);
    const later = assign(known, [seen(4, 20, 22), seen(3, 20, 25, -0.1), seen(0, 30, 35, 0.2)]);
    expect(later.slice(1)).toEqual([first[3], first[0]]);
    expect(first).not.toContain(later[0]);
  });
  it('akik egyszerre látszanak, sosem ugyanazok; kicsi, elmosott arcnál szigorúbb', () => {
    expect(new Set(assign([], [seen(0, 0, 5), seen(0, 3, 8)])).size).toBe(2);
    const blurry = (pixels: number) => [seen(0, 0, 5, 0.1, pixels), { ...seen(0, 6, 8, 0, pixels), prints: [Float32Array.from([0.57, 0.82, 0, 0, 0, 0, 0, 0])] }];
    expect(new Set(assign([], blurry(80))).size).toBe(1);
    expect(new Set(assign([], blurry(20))).size).toBe(2);
  });
});

describe('a Shorts kamerája', () => {
  const window = 0.3164;
  const track = (person: string, x: (t: number) => number, from: number, to: number, width = 0.12) => ({ sourceId: 'a', person, from, to, points: times(from, to).map((time) => ({ time, x: x(time), y: 0.4, width, height: width * 2 })) });
  const left = (x: number) => cropAround(x, window) * (1 - window);

  it('kis mozgásnál áll, nagynál lágyan utánamegy, és az arc végig a képen van', () => {
    const still = followFaces({ ...NO_FACES, tracks: [track('én', (t) => 0.5 + 0.02 * Math.sin(3 * t), 0, 20)] }, [clip(0, 20)], [], window);
    expect(still[0].points).toHaveLength(2);
    const where = (t: number) => (t < 5 ? 0.25 : t > 7 ? 0.75 : 0.25 + (t - 5) * 0.25);
    const runs = followFaces({ ...NO_FACES, tracks: [track('én', where, 0, 12)] }, [clip(0, 12)], [], window);
    let last = pathAt(runs, 0, true)!.x;
    for (let t = 0; t < 12; t += 1 / 30) {
      const { x } = pathAt(runs, t, true)!;
      expect(left(x)).toBeLessThan(where(t) - 0.06);
      expect(left(x) + window).toBeGreaterThan(where(t) + 0.06);
      expect(Math.abs(x - last)).toBeLessThan(0.3 / 30 + 1e-3); // nem ugrik
      last = x;
    }
  });
  it('vágásnál azonnal a helyén van, és arc nélkül ott marad, ahol volt', () => {
    const tracks = [track('én', (t) => (t < 10 ? 0.2 : 0.8), 0, 20)];
    const runs = followFaces({ ...NO_FACES, tracks }, [clip(0, 5), clip(15, 20), clip(30, 33)], [], window);
    expect([1, 4.9, 5.1, 9, 12].map((t) => Math.round(pathAt(runs, t, true)!.x * 20) / 20)).toEqual([0.2, 0.2, 0.8, 0.8, 0.8]);
  });
  it('a nagyobb arcot követi, hacsak nem mást választottak', () => {
    const tracks = [track('nagy', () => 0.3, 0, 10, 0.2), track('kicsi', () => 0.7, 0, 10, 0.1)];
    expect(pathAt(followFaces({ ...NO_FACES, tracks }, [clip(0, 10)], [], window), 5)!.x).toBeCloseTo(0.3);
    expect(pathAt(followFaces({ ...NO_FACES, tracks }, [clip(0, 10)], ['kicsi'], window), 5)!.x).toBeCloseTo(0.7);
    expect(followFaces(NO_FACES, [clip(0, 10)], [], window)).toEqual([]);
  });
});

it('a keresett kép mindkét oldala 32 többszöröse, a hosszabb 640', () => {
  expect([searchSize(3840, 2160), searchSize(1080, 1920), searchSize(480, 270)]).toEqual([{ width: 640, height: 352 }, { width: 352, height: 640 }, { width: 640, height: 352 }]);
});

describe.skipIf(!hasFfmpeg)('a valódi modellek', () => {
  const model = (name: string) => new Uint8Array(readFileSync(new URL(`../src/faces/models/${name}.onnx`, import.meta.url)));
  const frame = (file: string, n: number) => ({ data: new Uint8ClampedArray(pixels(file, n, 640, 352)), width: 640, height: 352 });

  it('megtalálják az arcokat, és megismerik ugyanazt az embert egy másik videóban', async () => {
    const detector = await FaceDetector.load(ort, model('yunet'));
    const matcher = await FaceMatcher.load(ort, model('sface'));
    const look = async (file: string, n: number) => {
      const picture = frame(file, n);
      const faces = (await detector.find(picture)).sort((a, b) => a.x - b.x);
      return { faces, prints: await Promise.all(faces.map((f) => matcher.print(faceChip(picture, f)))) };
    };
    const two = await look('arcok.mp4', 2);
    expect(two.faces).toHaveLength(2);
    const man = await look('arc-mozog.mp4', 30);
    expect(man.faces).toHaveLength(1);
    expect(likeness(man.prints[0], two.prints[1])).toBeGreaterThan(0.4);
    expect(likeness(man.prints[0], two.prints[0])).toBeLessThan(0.25);
  }, 30_000);
});
