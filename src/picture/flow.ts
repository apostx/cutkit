import type { Gray } from './follow';

const PATCH = 8;
const STRIDE = 4;
const ROUNDS = 12;
/** A legdurvább szint rövidebb oldala legalább ekkora. */
const SMALLEST = 16;

interface Level extends Gray {
  gx: Float32Array;
  gy: Float32Array;
}
/** Egy kocka egyre kisebb változatai, a legnagyobb elöl; két szomszédos képpárnál is használható. */
export type Pyramid = Level[];

function halve({ data, width, height }: Gray): Gray {
  const [w, h] = [width >> 1, height >> 1];
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = 2 * y * width + 2 * x;
    out[y * w + x] = (data[i] + data[i + 1] + data[i + width] + data[i + width + 1]) / 4;
  }
  return { data: out, width: w, height: h };
}

export function pyramidOf(image: Gray): Pyramid {
  const levels: Pyramid = [];
  for (let now = image; ; now = halve(now)) {
    const { data, width, height } = now;
    const [gx, gy] = [new Float32Array(data.length), new Float32Array(data.length)];
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = y * width + x;
      gx[i] = (data[x < width - 1 ? i + 1 : i] - data[x > 0 ? i - 1 : i]) / 2;
      gy[i] = (data[y < height - 1 ? i + width : i] - data[y > 0 ? i - width : i]) / 2;
    }
    levels.push({ ...now, gx, gy });
    if (Math.min(width, height) < 2 * SMALLEST) return levels;
  }
}

const clamp = (v: number, low: number, high: number) => (v < low ? low : v > high ? high : v);

/**
 * Képmozgás két kocka között: minden képponthoz megadja, hová került a másikon (x és y felváltva, képpontban).
 * Kis foltokat illeszt, durvától a finomig, és a foltok átlagából lesz a sűrű mozgás (DIS, Kroeger és társai, 2016).
 */
export function denseFlow(a: Pyramid, b: Pyramid): Float32Array {
  let flow: Float32Array | null = null;
  for (let level = a.length - 1; level >= 0; level--) {
    const { data, gx, gy, width: w, height: h } = a[level];
    const other = b[level].data;
    if (flow) flow = enlarge(flow, a[level + 1].width, a[level + 1].height, w, h);
    const [cols, rows] = [Math.ceil((w - PATCH) / STRIDE) + 1, Math.ceil((h - PATCH) / STRIDE) + 1];
    const found = new Float32Array(2 * cols * rows);
    /** A folt eltérése egy elmozdulásnál, a világosságkülönbség nélkül; közben összegyűjti, merre kellene javítani. */
    let [pushX, pushY] = [0, 0];
    const compare = (x0: number, y0: number, u: number, v: number) => {
      const [px, py] = [x0 + u, y0 + v];
      // A kép szélén kilógó folt a szélső képpontokat látja; így nem húzza el a szél a mozgást.
      const whole = px >= 0 && py >= 0 && px < w - PATCH - 1 && py < h - PATCH - 1;
      const [ix, iy] = [Math.floor(px), Math.floor(py)];
      const [fx, fy] = [px - ix, py - iy];
      const [w00, w10, w01, w11] = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy];
      let [sum, sx, sy, gxs, gys, squares] = [0, 0, 0, 0, 0, 0];
      for (let y = 0; y < PATCH; y++) {
        let i = (y0 + y) * w + x0;
        let j = (iy + y) * w + ix;
        for (let x = 0; x < PATCH; x++, i++, j++) {
          let there: number;
          if (whole) there = w00 * other[j] + w10 * other[j + 1] + w01 * other[j + w] + w11 * other[j + w + 1];
          else {
            const [xa, xb] = [clamp(ix + x, 0, w - 1), clamp(ix + x + 1, 0, w - 1)];
            const [ya, yb] = [clamp(iy + y, 0, h - 1) * w, clamp(iy + y + 1, 0, h - 1) * w];
            there = w00 * other[ya + xa] + w10 * other[ya + xb] + w01 * other[yb + xa] + w11 * other[yb + xb];
          }
          const d = there - data[i];
          sum += d;
          squares += d * d;
          sx += d * gx[i];
          sy += d * gy[i];
          gxs += gx[i];
          gys += gy[i];
        }
      }
      const n = PATCH * PATCH;
      pushX = sx - (sum * gxs) / n;
      pushY = sy - (sum * gys) / n;
      return squares - (sum * sum) / n;
    };
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const [x0, y0] = [Math.min(c * STRIDE, w - PATCH), Math.min(r * STRIDE, h - PATCH)];
      let [hxx, hxy, hyy, sgx, sgy] = [1e-3, 0, 1e-3, 0, 0];
      for (let y = 0; y < PATCH; y++) for (let x = 0, i = (y0 + y) * w + x0; x < PATCH; x++, i++) {
        hxx += gx[i] * gx[i];
        hxy += gx[i] * gy[i];
        hyy += gy[i] * gy[i];
        sgx += gx[i];
        sgy += gy[i];
      }
      const n = PATCH * PATCH;
      hxx -= (sgx * sgx) / n;
      hxy -= (sgx * sgy) / n;
      hyy -= (sgy * sgy) / n;
      // Sima felületen nincs mibe kapaszkodni: ott a kiinduló mozgás marad.
      const grip = 4;
      const det = (hxx + grip) * (hyy + grip) - hxy * hxy;
      const middle = 2 * ((y0 + PATCH / 2) * w + x0 + PATCH / 2);
      const at = 2 * (r * cols + c);
      let [u, v] = flow ? [flow[middle], flow[middle + 1]] : [0, 0];
      let best = compare(x0, y0, u, v);
      // A már kész szomszédok mozgása is jó kezdőpont lehet.
      for (const near of [c > 0 ? at - 2 : -1, r > 0 ? at - 2 * cols : -1]) {
        if (near < 0) continue;
        const [nu, nv] = [found[near], found[near + 1]];
        if (Math.abs(nu - u) + Math.abs(nv - v) < 0.25) continue;
        const score = compare(x0, y0, nu, nv);
        if (score < best) [u, v, best] = [nu, nv, score];
      }
      const [u0, v0] = [u, v];
      let [nowU, nowV] = [u, v];
      for (let k = 0; k < ROUNDS; k++) {
        const score = compare(x0, y0, nowU, nowV);
        if (score <= best) [u, v, best] = [nowU, nowV, score];
        else if (k > 2) break;
        const [du, dv] = [((hyy + grip) * pushX - hxy * pushY) / det, ((hxx + grip) * pushY - hxy * pushX) / det];
        nowU -= du;
        nowV -= dv;
        if (Math.abs(nowU - u0) + Math.abs(nowV - v0) > PATCH || du * du + dv * dv < 1e-3) break;
      }
      found[at] = u;
      found[at + 1] = v;
    }
    flow = spread(found, cols, rows, data, other, w, h);
  }
  return flow!;
}

/** A foltok mozgásából képpontonkénti mozgás: az számít jobban, amelyikkel a képpont jobban egyezik. */
function spread(found: Float32Array, cols: number, rows: number, data: Float32Array, other: Float32Array, w: number, h: number): Float32Array {
  const [sum, weight] = [new Float32Array(2 * w * h), new Float32Array(w * h)];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const [x0, y0] = [Math.min(c * STRIDE, w - PATCH), Math.min(r * STRIDE, h - PATCH)];
    const [u, v] = [found[2 * (r * cols + c)], found[2 * (r * cols + c) + 1]];
    for (let y = y0; y < y0 + PATCH; y++) for (let x = x0; x < x0 + PATCH; x++) {
      const [px, py] = [clamp(Math.round(x + u), 0, w - 1), clamp(Math.round(y + v), 0, h - 1)];
      const i = y * w + x;
      const k = 1 / Math.max(1, Math.abs(other[py * w + px] - data[i]));
      sum[2 * i] += u * k;
      sum[2 * i + 1] += v * k;
      weight[i] += k;
    }
  }
  for (let i = 0; i < weight.length; i++) {
    sum[2 * i] /= weight[i];
    sum[2 * i + 1] /= weight[i];
  }
  return soften(soften(sum, w, h), w, h);
}

/** 3×3-as átlag, hogy a foltok határa ne látsszon. */
function soften(flow: Float32Array, w: number, h: number): Float32Array {
  const [across, out] = [new Float32Array(flow.length), new Float32Array(flow.length)];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 2; c++) {
    const i = 2 * (y * w + x) + c;
    across[i] = (flow[x > 0 ? i - 2 : i] + flow[i] + flow[x < w - 1 ? i + 2 : i]) / 3;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 2; c++) {
    const i = 2 * (y * w + x) + c;
    out[i] = (across[y > 0 ? i - 2 * w : i] + across[i] + across[y < h - 1 ? i + 2 * w : i]) / 3;
  }
  return out;
}

function enlarge(flow: Float32Array, fw: number, fh: number, w: number, h: number): Float32Array {
  const out = new Float32Array(2 * w * h);
  for (let y = 0; y < h; y++) {
    const fy = clamp((y + 0.5) / 2 - 0.5, 0, fh - 1);
    const [y0, ty] = [Math.min(fh - 1, Math.floor(fy)), fy - Math.floor(fy)];
    const y1 = Math.min(fh - 1, y0 + 1);
    for (let x = 0; x < w; x++) {
      const fx = clamp((x + 0.5) / 2 - 0.5, 0, fw - 1);
      const [x0, tx] = [Math.min(fw - 1, Math.floor(fx)), fx - Math.floor(fx)];
      const x1 = Math.min(fw - 1, x0 + 1);
      for (let c = 0; c < 2; c++) {
        const top = flow[2 * (y0 * fw + x0) + c] * (1 - tx) + flow[2 * (y0 * fw + x1) + c] * tx;
        const low = flow[2 * (y1 * fw + x0) + c] * (1 - tx) + flow[2 * (y1 * fw + x1) + c] * tx;
        out[2 * (y * w + x) + c] = 2 * (top * (1 - ty) + low * ty);
      }
    }
  }
  return out;
}

/** A képpontok hányadánál zár az oda-vissza mozgás. Jelenetváltásnál szinte sehol. */
export function agreement(there: Float32Array, back: Float32Array, w: number, h: number): number {
  let [good, all] = [0, 0];
  for (let y = 2; y < h; y += 4) for (let x = 2; x < w; x += 4) {
    const i = 2 * (y * w + x);
    const [u, v] = [there[i], there[i + 1]];
    const [px, py] = [Math.round(x + u), Math.round(y + v)];
    if (px < 0 || py < 0 || px >= w || py >= h) continue;
    const j = 2 * (py * w + px);
    all++;
    if (Math.hypot(u + back[j], v + back[j + 1]) < 1.5) good++;
  }
  return all ? good / all : 0;
}
