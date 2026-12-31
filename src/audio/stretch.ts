import { silence, type Pcm } from './pcm';

/**
 * Gyorsítás a hangmagasság megtartásával (WSOLA). A hangot rövid, félig átfedő szeletekből rakja újra össze;
 * minden szeletet a várt helye körül oda igazít, ahol a hullám a legsimábban folytatja az előzőt.
 */
class Stretcher {
  /** Két szelet távolsága a kimeneten; a szelet ennek a kétszerese. */
  private readonly hop: number;
  private readonly reach: number;
  private readonly window: Float32Array;
  private tail: Pcm;
  /** A bemenetnek még szükséges része, és hogy hol kezdődik. */
  private input: Pcm = silence(0);
  private mono = new Float32Array(0);
  private base = 0;
  private slice = 0;
  private previous: number;

  constructor(private readonly speed: number, rate: number) {
    this.hop = Math.round(0.0125 * rate);
    this.reach = Math.round(0.008 * rate);
    this.window = Float32Array.from({ length: 2 * this.hop }, (_, i) => 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / this.hop));
    this.tail = silence(this.hop);
    this.previous = -this.hop;
  }

  push(block: Pcm): Pcm[] {
    const join = (a: Float32Array, b: Float32Array) => {
      const out = new Float32Array(a.length + b.length);
      out.set(a);
      out.set(b, a.length);
      return out;
    };
    if (this.slice === 0 && this.base === 0 && this.input[0].length < this.hop) {
      // A legelső szelet felfutását a felvétel eleje egészíti ki, így nem halkul be.
      const start = this.input[0].length;
      for (let ch = 0; ch < 2; ch++) {
        for (let i = start; i < Math.min(this.hop, start + block[0].length); i++) this.tail[ch][i] = this.window[this.hop + i] * block[ch][i - start];
      }
    }
    this.input = [join(this.input[0], block[0]), join(this.input[1], block[1])];
    this.mono = join(this.mono, block[0].map((v, i) => v + block[1][i]));

    const out: Pcm[] = [];
    for (;;) {
      const wanted = Math.round(this.slice * this.hop * this.speed);
      if (wanted + this.reach + 2 * this.hop > this.base + this.mono.length) break;
      const position = this.slice === 0 ? 0 : this.align(wanted);
      out.push(this.add(position));
      this.previous = position;
      this.slice++;
      const next = Math.round(this.slice * this.hop * this.speed) - this.reach;
      const unused = Math.min(position + this.hop, next) - this.base;
      if (unused > 0) {
        this.input = [this.input[0].slice(unused), this.input[1].slice(unused)];
        this.mono = this.mono.slice(unused);
        this.base += unused;
      }
    }
    return out;
  }

  /** A várt hely körül az a pont, ahol a hang a legjobban hasonlít az előző szelet természetes folytatására. */
  private align(wanted: number): number {
    const { mono, base } = this;
    const natural = this.previous + this.hop - base;
    const likeness = (at: number, stride: number) => {
      let xy = 0;
      let yy = 1e-9;
      for (let i = 0; i < 2 * this.hop; i += stride) {
        const y = mono[at + i];
        xy += mono[natural + i] * y;
        yy += y * y;
      }
      return xy / Math.sqrt(yy);
    };
    const search = (from: number, to: number, step: number, stride: number) => {
      let best = from;
      let top = -Infinity;
      for (let at = Math.max(from, 0); at <= to; at += step) {
        const value = likeness(at, stride);
        if (value > top) [top, best] = [value, at];
      }
      return best;
    };
    const center = wanted - base;
    const rough = search(center - this.reach, center + this.reach, 4, 4);
    return base + search(Math.max(rough - 3, center - this.reach), Math.min(rough + 3, center + this.reach), 1, 2);
  }

  private add(position: number): Pcm {
    const { hop, window } = this;
    const at = position - this.base;
    const out = silence(hop);
    for (let ch = 0; ch < 2; ch++) {
      const x = this.input[ch];
      const tail = this.tail[ch];
      for (let i = 0; i < hop; i++) {
        out[ch][i] = tail[i] + window[i] * x[at + i];
        tail[i] = window[hop + i] * x[at + hop + i];
      }
    }
    return out;
  }
}

/** A bejövő hang felgyorsítva, pontosan `frames` mintányi hosszan. */
export async function* stretch(input: AsyncIterable<Pcm>, speed: number, rate: number, frames: number): AsyncGenerator<Pcm, void, void> {
  const stretcher = new Stretcher(speed, rate);
  let written = 0;
  const fit = ([left, right]: Pcm): Pcm => {
    const count = Math.min(left.length, frames - written);
    written += count;
    return count === left.length ? [left, right] : [left.slice(0, count), right.slice(0, count)];
  };
  for await (const block of input) {
    for (const out of stretcher.push(block)) if (written < frames) yield fit(out);
  }
  while (written < frames) {
    for (const out of stretcher.push(silence(Math.round(rate / 10)))) if (written < frames) yield fit(out);
  }
}
