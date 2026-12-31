import type { Range } from '../audio/silence';
import type { Pcm } from '../audio/pcm';

/** Harmadolja a mintavételt (48 → 16 kHz). Előbb kiszűri a 8 kHz fölötti hangot, különben az visszahajolna a beszédbe. */
export class Thirds {
  private static readonly HALF = 48;
  private static readonly KERNEL = (() => {
    const { HALF } = Thirds;
    const cutoff = 0.92 / 3;
    const kernel = Float32Array.from({ length: 2 * HALF + 1 }, (_, i) => {
      const x = i - HALF;
      const sinc = x === 0 ? cutoff : Math.sin(Math.PI * cutoff * x) / (Math.PI * x);
      return sinc * (0.5 + 0.5 * Math.cos((Math.PI * x) / (HALF + 1)));
    });
    const sum = kernel.reduce((a, b) => a + b, 0);
    return kernel.map((v) => v / sum);
  })();
  private rest = new Float32Array(Thirds.HALF);
  /** Hol jön a következő kimeneti minta a `rest` elejétől. */
  private next = Thirds.HALF;

  push([left, right]: Pcm): Float32Array {
    const { HALF, KERNEL } = Thirds;
    const input = new Float32Array(this.rest.length + left.length);
    input.set(this.rest);
    for (let i = 0; i < left.length; i++) input[this.rest.length + i] = (left[i] + right[i]) / 2;
    const out: number[] = [];
    let at = this.next;
    for (; at + HALF < input.length; at += 3) {
      let sum = 0;
      for (let k = -HALF; k <= HALF; k++) sum += input[at + k] * KERNEL[k + HALF];
      out.push(sum);
    }
    const keep = at - HALF;
    this.rest = input.slice(keep);
    this.next = HALF;
    return Float32Array.from(out);
  }

  flush(): Float32Array {
    const silent = new Float32Array(Thirds.HALF);
    return this.push([silent, silent]);
  }
}

const SHORTEST = 8;
const LONGEST = 25;

/** Fél percnél rövidebb részekre bontja a hangot, lehetőleg a leghosszabb szünet közepén, hogy szó ne vágódjon ketté. */
export function chunks(total: number, silences: readonly Range[]): Range[] {
  const out: Range[] = [];
  let from = 0;
  while (total - from > LONGEST) {
    const pauses = silences.filter((s) => (s.from + s.to) / 2 > from + SHORTEST && (s.from + s.to) / 2 < from + LONGEST);
    const best = pauses.reduce<Range | null>((top, s) => (!top || s.to - s.from > top.to - top.from ? s : top), null);
    const to = best ? (best.from + best.to) / 2 : from + LONGEST;
    out.push({ from, to });
    from = to;
  }
  if (total - from > 0.1) out.push({ from, to: total });
  return out;
}
