import type { Matrix } from '../model/view';

/** Egy kocka igazítása: eltolás a kép szélességének és magasságának arányában, és elfordítás radiánban. */
export interface Nudge {
  time: number;
  x: number;
  y: number;
  turn: number;
}

/** Ennyivel nagyít, hogy legyen hová mozdítani a képet, és legfeljebb ennyi másodpercnyi mozgást simít össze. */
export const STRENGTHS = { soft: { zoom: 1.06, reach: 0.5 }, strong: { zoom: 1.15, reach: 1.2 } } as const;
export type Strength = keyof typeof STRENGTHS;

/** Ennyi pontnak kell egyetértenie, különben vágásnak vesszük, és újrakezdjük. */
const AGREE = 0.25;

/** Befér-e az igazított kép: nem marad-e üres sarok. */
function fits(x: number, y: number, turn: number, zoom: number, ratio: number): boolean {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  // Magasságegységben számolunk, hogy a forgatás arányos legyen.
  const [tx, ty] = [x * ratio, y];
  const [px, py] = [Math.abs(c * tx + s * ty), Math.abs(-s * tx + c * ty)];
  const [hx, hy] = [(ratio * Math.abs(c) + Math.abs(s)) / 2 / zoom, (ratio * Math.abs(s) + Math.abs(c)) / 2 / zoom];
  return px + hx <= ratio / 2 + 1e-9 && py + hy <= 0.5 + 1e-9;
}

/** Súlyozott egyenes illesztése az `at` köré: a széleken és egyenletes pásztázásnál sem marad le. */
function smoothAt(times: readonly number[], values: readonly number[], at: number, sigma: number): number {
  const [from, to] = [times[at] - 2.5 * sigma, times[at] + 2.5 * sigma];
  let [w, wt, wtt, wv, wtv] = [0, 0, 0, 0, 0];
  const take = (i: number) => {
    const t = times[i] - times[at];
    const weight = Math.exp((-t * t) / (2 * sigma * sigma));
    w += weight;
    wt += weight * t;
    wtt += weight * t * t;
    wv += weight * values[i];
    wtv += weight * t * values[i];
  };
  for (let i = at; i >= 0 && times[i] >= from; i--) take(i);
  for (let i = at + 1; i < times.length && times[i] <= to; i++) take(i);
  const det = w * wtt - wt * wt;
  return Math.abs(det) < 1e-9 ? wv / w : (wtt * wv - wt * wtv) / det;
}

/** A mért mozgásból (a kép arányában) kiszámolja, melyik kockát hogyan kell igazítani. `ratio` a kép szélessége a magasságához. */
export function steadyPlan(moves: readonly { time: number; dx: number; dy: number; turn: number; agree: number }[], strength: Strength, ratio: number): Nudge[] {
  const { zoom, reach } = STRENGTHS[strength];
  const out: Nudge[] = [];
  let start = 0;
  while (start < moves.length) {
    let end = start + 1;
    while (end < moves.length && moves[end].agree >= AGREE) end++;
    const part = moves.slice(start, end);
    const times = part.map((m) => m.time);
    const path = { x: [0], y: [0], turn: [0] };
    for (const move of part.slice(1)) {
      path.x.push(path.x[path.x.length - 1] + move.dx);
      path.y.push(path.y[path.y.length - 1] + move.dy);
      path.turn.push(path.turn[path.turn.length - 1] + move.turn);
    }
    const keys = ['x', 'y', 'turn'] as const;
    const at = (i: number, sigma: number) => keys.map((key) => (sigma < 0.02 ? 0 : smoothAt(times, path[key], i, sigma) - path[key][i]));
    // Annyit igazít, amennyi a ráhagyásba belefér. Ahol nem elég, ott a kamerával együtt mozdul tovább, ugrás nélkül.
    times.forEach((time, i) => {
      const [x, y, turn] = at(i, reach);
      let [low, high] = [0, 1];
      const share = (k: number) => ({ x: x * k, y: y * k, turn: turn * k });
      const good = (n: { x: number; y: number; turn: number }) => fits(n.x, n.y, n.turn, zoom, ratio);
      if (!good(share(1))) {
        for (let step = 0; step < 12; step++) {
          const middle = (low + high) / 2;
          if (good(share(middle))) low = middle;
          else high = middle;
        }
      } else low = 1;
      out.push({ time, ...share(low) });
    });
    start = end;
  }
  return out;
}

/** A hozzá legközelebbi kocka igazítása. */
export function nudgeAt<T extends { time: number }>(plan: readonly T[], time: number): T {
  let [low, high] = [0, plan.length - 1];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (plan[middle].time < time) low = middle + 1;
    else high = middle;
  }
  return low > 0 && time - plan[low - 1].time < plan[low].time - time ? plan[low - 1] : plan[low];
}

/** A kocka képpontjaiból az igazított kép képpontjaiba visz. */
export function nudgeMatrix({ x, y, turn }: Omit<Nudge, 'time'>, zoom: number, width: number, height: number): Matrix {
  const [a, b] = [Math.cos(turn) * zoom, Math.sin(turn) * zoom];
  const [cx, cy] = [width / 2, height / 2];
  return { a, b, c: -b, d: a, e: cx - a * cx + b * cy + x * width * zoom, f: cy - b * cx - a * cy + y * height * zoom };
}
