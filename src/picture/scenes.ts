import { VideoSampleSink, type InputVideoTrack } from 'mediabunny';

const [WIDTH, HEIGHT] = [48, 27];
/** Ekkora átlagos változás kell két egymást követő kocka közt, 0–255 skálán. */
const LEAST = 14;
/** És ennyiszer nagyobb, mint ami körülötte szokásos: a gyors mozgás nem jelenetváltás. */
const JUMP = 4;
const AROUND = 12;

/** Kockánként egy apró kép; a változást abból mérjük. */
export interface Glance {
  time: number;
  pixels: Uint8ClampedArray;
}

export const apart = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
  let sum = 0;
  for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
  return sum / (a.length * 0.75);
};

/** Jelenetváltások kockák sorából; adatfolyamként dolgozik, hogy hosszú videónál se fogyjon a memória. */
export class SceneFinder {
  readonly cuts: number[] = [];
  /** A legutóbbi kockák: a villanást (vaku) csak a folytatásból lehet megkülönböztetni. */
  private recent: Glance[] = [];
  private changes: { time: number; change: number; before: Uint8ClampedArray }[] = [];

  add(glance: Glance) {
    const last = this.recent[this.recent.length - 1];
    if (last) this.changes.push({ time: glance.time, change: apart(last.pixels, glance.pixels), before: last.pixels });
    this.recent.push(glance);
    if (this.recent.length > 3 * AROUND) this.recent.shift();
    if (this.changes.length > 2 * AROUND) this.judge(this.changes.length - AROUND - 1);
    if (this.changes.length > 3 * AROUND) this.changes.shift();
  }

  private judged = -Infinity;
  private judge(index: number) {
    const item = this.changes[index];
    if (!item || item.time <= this.judged) return;
    this.judged = item.time;
    if (item.change < LEAST) return;
    const near = this.changes.filter((_, i) => i !== index && Math.abs(i - index) <= AROUND).map(({ change }) => change).sort((a, b) => a - b);
    const usual = near[Math.floor(near.length * 0.8)] ?? 0;
    if (item.change < JUMP * Math.max(1, usual)) return;
    // Villanás: pár kocka múlva megint olyan, mint előtte volt.
    const at = this.recent.findIndex(({ time }) => time === item.time);
    const [before, after] = [this.recent.slice(Math.max(0, at - 7), at - 1), this.recent.slice(at + 1, at + 7)];
    const same = (list: readonly Glance[], pixels: Uint8ClampedArray) => list.some((g) => apart(g.pixels, pixels) < item.change * 0.35);
    if (same(after, item.before) || same(before, this.recent[at].pixels)) return;
    this.cuts.push(item.time);
  }

  finish(): number[] {
    for (let i = 0; i < this.changes.length; i++) this.judge(i);
    return this.cuts;
  }
}

/** Végignézi a felvétel egy részét; a jelenetek első kockájának idejét adja vissza. */
export async function findScenes(track: InputVideoTrack, from: number, to: number, onTime: (time: number) => void, signal?: AbortSignal): Promise<number[]> {
  const context = new OffscreenCanvas(WIDTH, HEIGHT).getContext('2d', { willReadFrequently: true, alpha: false })!;
  const finder = new SceneFinder();
  for await (const sample of new VideoSampleSink(track).samples(from, to)) {
    try {
      signal?.throwIfAborted();
      sample.draw(context, 0, 0, WIDTH, HEIGHT);
      finder.add({ time: sample.timestamp, pixels: context.getImageData(0, 0, WIDTH, HEIGHT).data });
      onTime(sample.timestamp);
    } finally {
      sample.close();
    }
  }
  return finder.finish().filter((time) => time > from + 1e-3 && time < to - 1e-3);
}
