import { describe, expect, it } from 'vitest';
import { RegionTracker, SURE, type Gray } from '../src/picture/follow';
import { findKeyColor } from '../src/picture/key';
import { MotionMeter } from '../src/picture/motion';
import { STRENGTHS, nudgeAt, nudgeMatrix, steadyPlan } from '../src/picture/steady';

let seed = 3;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const WAVES = Array.from({ length: 40 }, () => [(random() - 0.5) * 0.7, (random() - 0.5) * 0.7, random() * 6.3, 4 + random() * 8]);
/** Folytonos mintázat, hogy tetszőleges, törtnyi elmozdulást is pontosan ismerjünk. */
const texture = (x: number, y: number) => WAVES.reduce((sum, [a, b, p, s]) => sum + s * Math.sin(a * x + b * y + p), 128);
const [W, H] = [240, 136];
const paint = (value: (x: number, y: number) => number): Gray => {
  const data = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data[y * W + x] = value(x, y);
  return { data, width: W, height: H };
};
const moved = (dx: number, dy: number, turn: number): Gray => paint((x, y) => {
  const [px, py] = [x - W / 2 - dx, y - H / 2 - dy];
  return texture(Math.cos(turn) * px + Math.sin(turn) * py, -Math.sin(turn) * px + Math.cos(turn) * py);
});

describe('a kamera mozgása', () => {
  it('eltolást és elfordulást képpontnál finomabban mér', () => {
    const meter = new MotionMeter();
    meter.add(moved(0, 0, 0));
    const m = meter.add(moved(3.4, -2.2, 0.01));
    expect(m.dx).toBeCloseTo(3.4, 0.5);
    expect(Math.abs(m.dx - 3.4) + Math.abs(m.dy + 2.2)).toBeLessThan(0.15);
    expect(Math.abs(m.turn - 0.01)).toBeLessThan(0.001);
    expect(m.agree).toBeGreaterThan(0.8);
  });
  it('a kép előtt elhaladó tárgyat nem nézi kameramozgásnak, a vágást pedig felismeri', () => {
    const meter = new MotionMeter();
    const scene = (k: number) => paint((x, y) => (x > 60 + k * 9 && x < 140 + k * 9 && y > 20 ? texture(x - k * 9 + 500, y + 300) : texture(x + k, y)));
    meter.add(scene(0));
    const m = meter.add(scene(1));
    expect(Math.abs(m.dx + 1) + Math.abs(m.dy)).toBeLessThan(0.2);
    expect(meter.add(paint((x, y) => texture(x * 1.7 + 900, y * 1.3 - 700))).agree).toBeLessThan(0.25);
  });
});

describe('a remegés elsimítása', () => {
  const ratio = 16 / 9;
  const shaky = (pan: number, size: number) => {
    const at = (t: number) => ({ x: pan * t + size * Math.sin(31 * t) + size * 0.6 * Math.sin(17 * t + 1), y: size * 1.2 * Math.sin(23 * t), turn: 0.006 * Math.sin(27 * t) });
    return Array.from({ length: 150 }, (_, i) => {
      const [a, b] = [at(Math.max(0, i - 1) / 30), at(i / 30)];
      return { time: 5 + i / 30, dx: b.x - a.x, dy: b.y - a.y, turn: b.turn - a.turn, agree: 1 };
    });
  };
  const jitter = (values: number[]) => Math.sqrt(values.slice(2).reduce((sum, v, i) => sum + (v - 2 * values[i + 1] + values[i]) ** 2, 0) / values.length);

  for (const [name, pan, size] of [['álló kamera', 0, 0.006], ['pásztázás', 0.15, 0.006], ['nagy rázkódás', 0.05, 0.05]] as const) {
    it(`${name}: nyugodtabb, és sosem marad üres sarok`, () => {
      const moves = shaky(pan, size);
      const plan = steadyPlan(moves, 'strong', ratio);
      let x = 0;
      const path = moves.map((m) => (x += m.dx));
      expect(jitter(path.map((v, i) => v + plan[i].x))).toBeLessThan(jitter(path) * (size > 0.02 ? 0.75 : 0.1));
      for (const nudge of plan) {
        // A kimenet mind a négy sarka a felvételen belülről jön.
        const m = nudgeMatrix(nudge, STRENGTHS.strong.zoom, 1600, 900);
        for (const [u, v] of [[0, 0], [1600, 0], [0, 900], [1600, 900]]) {
          const size2 = m.a ** 2 + m.b ** 2;
          const [px, py] = [(m.a * (u - m.e) + m.b * (v - m.f)) / size2, (m.a * (v - m.f) - m.b * (u - m.e)) / size2];
          expect(Math.min(px, py, 1600 - px, 900 - py)).toBeGreaterThan(-0.01);
        }
      }
    });
  }
  it('vágásnál újrakezdi: a két jelenet nem húzza egymást', () => {
    const moves = shaky(0, 0.006);
    moves[70] = { ...moves[70], dx: 0.4, agree: 0.05 };
    const plan = steadyPlan(moves, 'strong', ratio);
    expect(Math.max(...plan.map((n) => Math.abs(n.x)))).toBeLessThan(0.02);
  });
  it('a legközelebbi kockát veszi', () => {
    const plan = [0, 0.04, 0.08].map((time) => ({ time, x: time, y: 0, turn: 0 }));
    expect([-1, 0.019, 0.021, 0.05, 9].map((t) => nudgeAt(plan, t).time)).toEqual([0, 0, 0.04, 0.04, 0.08]);
  });
});

describe('tárgykövetés', () => {
  const back = paint((u, v) => texture(u, v) * 0.6 + 40).data;
  const frame = (x: number, y: number, hidden = false) => paint((u, v) => (!hidden && Math.abs(u - x) < 18 && Math.abs(v - y) < 10 ? texture((u - x) * 2.3 + 1000, (v - y) * 2.3) : back[v * W + u]));
  it('végigmegy a tárggyal, és szól, ha eltűnt', () => {
    const at = (i: number): [number, number] => [70 + i * 2.5, 60 + 20 * Math.sin(i / 6)];
    const tracker = new RegionTracker(frame(...at(0)), { x: 70, y: 60, width: 36, height: 20 });
    for (let i = 1; i <= 35; i++) {
      const found = tracker.update(frame(...at(i)));
      expect(Math.hypot(found.x - at(i)[0], found.y - at(i)[1]), `${i}`).toBeLessThan(3);
      expect(found.sure).toBeGreaterThan(SURE);
    }
    const after = Array.from({ length: 6 }, () => tracker.update(frame(0, 0, true)).sure);
    expect(Math.max(...after)).toBeLessThan(SURE);
  });
});

it('a háttér színe: zöldet és kéket talál, a szürke szobát és a bőrszínt nem', () => {
  const picture = (back: [number, number, number]) => {
    const data = new Uint8ClampedArray(80 * 45 * 4);
    for (let i = 0; i < 80 * 45; i++) {
      const person = Math.abs((i % 80) - 40) < 15 && i > 80 * 12;
      const light = 0.8 + 0.3 * ((i % 80) / 80);
      data.set([...(person ? [214, 160, 130] : back.map((v) => v * light)), 255], i * 4);
    }
    return findKeyColor(data, 80, 45);
  };
  const green = picture([40, 180, 70])!;
  expect(green[1]).toBeGreaterThan(green[0] * 2);
  const blue = picture([30, 70, 200])!;
  expect(blue[2]).toBeGreaterThan(blue[0] * 2);
  expect(picture([150, 150, 145])).toBeNull();
  expect(picture([190, 140, 110])).toBeNull();
});
