import { RATE } from './loudness';
import type { Pcm } from './pcm';

/** Másodpercenként nézzük. */
const WINDOW = RATE;
/** Csak ennél hangosabb résznél lehet túlvezérlés. */
const LOUD = 0.8;
/** A hangerő-eloszlás ennyi részre osztva a csúcsig. */
const BINS = 20;
/** Ennyiszer több minta legyen a csúcs közelében, mint alatta; rendes hangnál ott fogy. */
const HUMP = 1.25;
/** És legalább ekkora része az összesnek. */
const SHARE = 0.003;

/**
 * Túlvezérelt, recsegő hang: a hullámok teteje le van vágva. A tömörítés ezt elmossa, de a levágott
 * csúcsok akkor is ugyanott torlódnak: a hangerő eloszlásában púp lesz a csúcs közelében.
 */
export class ClippingMeter {
  /** Melyik másodpercek torzak. */
  readonly bad: number[] = [];
  private readonly window: [Float32Array, Float32Array] = [new Float32Array(WINDOW), new Float32Array(WINDOW)];
  private filled = 0;
  private second = 0;

  add(block: Pcm) {
    for (let i = 0; i < block[0].length;) {
      const count = Math.min(WINDOW - this.filled, block[0].length - i);
      for (const ch of [0, 1]) this.window[ch].set(block[ch].subarray(i, i + count), this.filled);
      this.filled += count;
      i += count;
      if (this.filled === WINDOW) this.judge();
    }
  }

  private judge() {
    if (this.window.some((channel) => humped(channel))) this.bad.push(this.second);
    this.second++;
    this.filled = 0;
  }
}

function humped(channel: Float32Array): boolean {
  const bins = new Float64Array(BINS);
  let peak = 0;
  for (const x of channel) peak = Math.max(peak, Math.abs(x));
  if (peak < LOUD) return false;
  for (const x of channel) bins[Math.min(BINS - 1, Math.floor((Math.abs(x) / peak) * BINS))]++;
  // A tiszta zenei hang is sok időt tölt a csúcsán, de alig van benne halk minta; beszédben az a legtöbb.
  if (bins[0] + bins[1] < channel.length * 0.15) return false;
  let least = Infinity;
  for (let i = BINS / 2; i < BINS - 1; i++) {
    const near = (bins[i] + bins[i + 1]) / 2;
    if (near > least * HUMP && near * 2 > channel.length * SHARE) return true;
    least = Math.min(least, near);
  }
  return false;
}
