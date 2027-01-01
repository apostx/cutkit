import type { Gray } from './follow';

/** Ennyit mozdult a kép egyik kockáról a másikra: eltolás képpontban és elfordulás radiánban, a kép közepe körül. */
export interface Motion {
  dx: number;
  dy: number;
  turn: number;
  /** A pontok hányada, ami egyetért ebben; kicsi, ha például vágás volt. */
  agree: number;
}

interface Level extends Gray {
  gx: Float32Array;
  gy: Float32Array;
}

const LEVELS = 4;
const HALF = 5;
const [COLUMNS, ROWS] = [14, 9];

const withGradient = ({ data, width, height }: Gray): Level => {
  const [gx, gy] = [new Float32Array(data.length), new Float32Array(data.length)];
  for (let y = 1; y < height - 1; y++) {
    for (let i = y * width + 1; i < (y + 1) * width - 1; i++) {
      gx[i] = (data[i + 1] - data[i - 1]) / 2;
      gy[i] = (data[i + width] - data[i - width]) / 2;
    }
  }
  return { data, width, height, gx, gy };
};

const halve = ({ data, width, height }: Gray): Gray => {
  const [w, h] = [width >> 1, height >> 1];
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = 2 * y * width + 2 * x;
      out[y * w + x] = (data[i] + data[i + 1] + data[i + width] + data[i + width + 1]) / 4;
    }
  }
  return { data: out, width: w, height: h };
};

const pyramid = (gray: Gray): Level[] => {
  const levels = [withGradient(gray)];
  while (levels.length < LEVELS) levels.push(withGradient(halve(levels[levels.length - 1])));
  return levels;
};

/** Jól követhető pontok: a kép minden részéből a legsarkosabb. */
function corners({ gx, gy, width, height }: Level): { x: number; y: number }[] {
  const edge = HALF + 3;
  const found: { x: number; y: number; value: number }[] = [];
  const [cellW, cellH] = [(width - 2 * edge) / COLUMNS, (height - 2 * edge) / ROWS];
  for (let row = 0; row < ROWS; row++) {
    for (let column = 0; column < COLUMNS; column++) {
      let best = { x: 0, y: 0, value: 0 };
      for (let y = Math.ceil(edge + row * cellH); y < edge + (row + 1) * cellH; y += 3) {
        for (let x = Math.ceil(edge + column * cellW); x < edge + (column + 1) * cellW; x += 3) {
          let [xx, xy, yy] = [0, 0, 0];
          for (let v = -3; v <= 3; v++) {
            for (let i = (y + v) * width + x - 3; i <= (y + v) * width + x + 3; i++) {
              xx += gx[i] * gx[i];
              xy += gx[i] * gy[i];
              yy += gy[i] * gy[i];
            }
          }
          const value = (xx + yy - Math.sqrt((xx - yy) ** 2 + 4 * xy * xy)) / 2;
          if (value > best.value) best = { x, y, value };
        }
      }
      if (best.value > 60) found.push(best);
    }
  }
  return found;
}

const sample = (data: Float32Array, width: number, height: number, x: number, y: number) => {
  const sx = Math.min(width - 1.001, Math.max(0, x));
  const sy = Math.min(height - 1.001, Math.max(0, y));
  const [x0, y0] = [sx | 0, sy | 0];
  const [fx, fy] = [sx - x0, sy - y0];
  const i = y0 * width + x0;
  return (data[i] * (1 - fx) + data[i + 1] * fx) * (1 - fy) + (data[i + width] * (1 - fx) + data[i + width + 1] * fx) * fy;
};

const COUNT = (2 * HALF + 1) ** 2;
const [patch, px, py] = [new Float32Array(COUNT), new Float32Array(COUNT), new Float32Array(COUNT)];

/** Hová került a pont a következő kockán (Lucas–Kanade, durvától a finomig). Null, ha nem található. */
function chase(from: readonly Level[], to: readonly Level[], x: number, y: number): { x: number; y: number } | null {
  let [dx, dy] = [0, 0];
  for (let level = LEVELS - 1; level >= 0; level--) {
    const [a, b] = [from[level], to[level]];
    const scale = 2 ** -level;
    const [cx, cy] = [(x + 0.5) * scale - 0.5, (y + 0.5) * scale - 0.5];
    dx *= 2;
    dy *= 2;
    let [xx, xy, yy, k] = [0, 0, 0, 0];
    for (let v = -HALF; v <= HALF; v++) {
      for (let u = -HALF; u <= HALF; u++, k++) {
        patch[k] = sample(a.data, a.width, a.height, cx + u, cy + v);
        px[k] = sample(a.gx, a.width, a.height, cx + u, cy + v);
        py[k] = sample(a.gy, a.width, a.height, cx + u, cy + v);
        xx += px[k] * px[k];
        xy += px[k] * py[k];
        yy += py[k] * py[k];
      }
    }
    const det = xx * yy - xy * xy;
    if (det < 1e-3) continue;
    let left = Infinity;
    for (let step = 0; step < 10; step++) {
      let [ex, ey, error] = [0, 0, 0];
      k = 0;
      for (let v = -HALF; v <= HALF; v++) {
        for (let u = -HALF; u <= HALF; u++, k++) {
          const off = patch[k] - sample(b.data, b.width, b.height, cx + dx + u, cy + dy + v);
          ex += off * px[k];
          ey += off * py[k];
          error += Math.abs(off);
        }
      }
      const [mx, my] = [(yy * ex - xy * ey) / det, (xx * ey - xy * ex) / det];
      dx += mx;
      dy += my;
      left = error / COUNT;
      if (mx * mx + my * my < 4e-4) break;
    }
    if (level === 0 && left > 18) return null;
  }
  const [nx, ny] = [x + dx, y + dy];
  return nx > 1 && ny > 1 && nx < from[0].width - 2 && ny < from[0].height - 2 ? { x: nx, y: ny } : null;
}

interface Pair { x: number; y: number; u: number; v: number }

/** Merev mozgás a pontpárokból, legkisebb négyzetekkel; a nagyítást is megbecsüli, hogy a zoomolás ne látsszon elfordulásnak. */
function fit(pairs: readonly Pair[]): { a: number; b: number; e: number; f: number } | null {
  let [mx, my, mu, mv] = [0, 0, 0, 0];
  for (const p of pairs) [mx, my, mu, mv] = [mx + p.x, my + p.y, mu + p.u, mv + p.v];
  const n = pairs.length;
  [mx, my, mu, mv] = [mx / n, my / n, mu / n, mv / n];
  let [dot, cross, size] = [0, 0, 0];
  for (const p of pairs) {
    const [x, y, u, v] = [p.x - mx, p.y - my, p.u - mu, p.v - mv];
    dot += x * u + y * v;
    cross += x * v - y * u;
    size += x * x + y * y;
  }
  if (size < 1e-6) return null;
  const [a, b] = [dot / size, cross / size];
  return { a, b, e: mu - a * mx + b * my, f: mv - b * mx - a * my };
}

/** Kockáról kockára megméri, hogyan mozdult a teljes kép; a benne mozgó dolgokat kihagyja. */
export class MotionMeter {
  private previous: Level[] | null = null;
  private seed = 7;
  private random() {
    return (this.seed = (this.seed * 16807) % 2147483647) / 2147483647;
  }

  add(gray: Gray): Motion {
    const now = pyramid(gray);
    const before = this.previous;
    this.previous = now;
    const none = { dx: 0, dy: 0, turn: 0, agree: 0 };
    if (!before) return none;
    const [cx, cy] = [gray.width / 2, gray.height / 2];
    const points = corners(before[0]);
    const pairs: Pair[] = [];
    for (const { x, y } of points) {
      const to = chase(before, now, x, y);
      if (to) pairs.push({ x: x - cx, y: y - cy, u: to.x - cx, v: to.y - cy });
    }
    if (points.length < 6) return { ...none, agree: 1 }; // sötét vagy egyszínű kép: nincs mihez igazítani
    if (pairs.length < 6) return none;
    const near = (m: NonNullable<ReturnType<typeof fit>>, limit: number) =>
      pairs.filter((p) => Math.hypot(m.a * p.x - m.b * p.y + m.e - p.u, m.b * p.x + m.a * p.y + m.f - p.v) < limit);
    let best: Pair[] = [];
    for (let i = 0; i < 80; i++) {
      const [p, q] = [pairs[Math.floor(this.random() * pairs.length)], pairs[Math.floor(this.random() * pairs.length)]];
      const model = p === q || Math.hypot(p.x - q.x, p.y - q.y) < gray.width * 0.15 ? null : fit([p, q]);
      if (!model || Math.abs(Math.hypot(model.a, model.b) - 1) > 0.15) continue;
      const own = near(model, 0.8);
      if (own.length > best.length) best = own;
    }
    const first = best.length >= 4 ? fit(best) : null;
    const model = first && fit(near(first, 0.5).length >= 4 ? near(first, 0.5) : best);
    if (!model) return none;
    return { dx: model.e, dy: model.f, turn: Math.atan2(model.b, model.a), agree: best.length / points.length };
  }
}
