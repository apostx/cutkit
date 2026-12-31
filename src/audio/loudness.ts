import type { Pcm, Stage } from './pcm';

/** A hangfeldolgozás mindig ezen a mintavételen megy, a szűrők együtthatói is ehhez valók. */
export const RATE = 48000;
/** 100 ms */
export const HOP = RATE / 10;

/** A YouTube nagyjából erre a szintre halkítja a hangosabb videókat; a halkabbakat nem hangosítja fel. */
export const TARGET_LUFS = -14;
const MAX_BOOST = 26;

const toDb = (energy: number) => -0.691 + 10 * Math.log10(energy);
const fromDb = (db: number) => 10 ** ((db + 0.691) / 10);

// ITU-R BS.1770 K-súlyozás 48 kHz-en: fejhatás, majd mélyvágó.
const SHELF = [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585];
const HIGHPASS = [1, -2, 1, -1.99004745483398, 0.99007225036621];

/** Hangerőmérő: alapesetben 100 ms-onként jegyzi a K-súlyozott energiát. */
export class LoudnessMeter {
  readonly energies: number[] = [];
  private readonly state = [new Float64Array(8), new Float64Array(8)];
  private sum = 0;
  private count = 0;

  constructor(private readonly hop = HOP) {}

  add(block: Pcm) {
    const length = block[0].length;
    for (let i = 0; i < length; i++) {
      for (let ch = 0; ch < 2; ch++) {
        const s = this.state[ch];
        const x = block[ch][i];
        const y = SHELF[0] * x + SHELF[1] * s[0] + SHELF[2] * s[1] - SHELF[3] * s[2] - SHELF[4] * s[3];
        s[1] = s[0]; s[0] = x; s[3] = s[2]; s[2] = y;
        const z = HIGHPASS[0] * y + HIGHPASS[1] * s[4] + HIGHPASS[2] * s[5] - HIGHPASS[3] * s[6] - HIGHPASS[4] * s[7];
        s[5] = s[4]; s[4] = y; s[7] = s[6]; s[6] = z;
        this.sum += z * z;
      }
      if (++this.count === this.hop) {
        this.energies.push(this.sum / this.hop);
        this.sum = 0;
        this.count = 0;
      }
    }
  }
}

/** 400 ms-os blokkok, 100 ms-os lépésekkel. */
function blocks(energies: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i + 4 <= energies.length; i++) {
    out.push((energies[i] + energies[i + 1] + energies[i + 2] + energies[i + 3]) / 4);
  }
  return out;
}

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

/** Átlagos hangerő LUFS-ban, a csendes részek nélkül (BS.1770 kapuzás). Teljes csendnél -Infinity. */
export function integratedLoudness(energies: readonly number[]): number {
  const loud = blocks(energies).filter((e) => e > fromDb(-70));
  if (loud.length === 0) return -Infinity;
  const gate = fromDb(toDb(mean(loud)) - 10);
  return toDb(mean(loud.filter((e) => e > gate)));
}

/**
 * Erősítés 100 ms-onként, dB-ben: a halkabb és hangosabb részeket közelebb hozza egymáshoz,
 * majd az egészet a célszintre állítja. A szüneteket nem hangosítja fel külön.
 */
export function levelingGains(energies: readonly number[], target = TARGET_LUFS): Float32Array {
  const gains = new Float32Array(energies.length + 1);
  const overall = integratedLoudness(energies);
  if (!Number.isFinite(overall)) return gains;

  // Ami ennél is halkabb, az háttér vagy szünet: azt nem hozzuk fel.
  const gate = fromDb(overall - 22);
  const active = blocks(energies).map((e) => (e > gate ? e : 0));
  const reach = 60; // ±6 másodperc
  const kernel = Array.from({ length: reach + 1 }, (_, d) => Math.exp(-0.5 * (d / 25) ** 2));
  for (let i = 0; i < gains.length; i++) {
    let sum = 0;
    let weight = 0;
    for (let d = -reach; d <= reach; d++) {
      const e = active[i + d - 2]; // a blokk közepe két lépéssel a kezdete után van
      if (!e) continue;
      sum += e * kernel[Math.abs(d)];
      weight += kernel[Math.abs(d)];
    }
    if (weight === 0) continue;
    // Ahol kevés a támpont, ott óvatosabb.
    const trust = Math.min(1, weight / 8);
    gains[i] = trust * Math.min(12, Math.max(-6, 0.75 * (overall - toDb(sum / weight))));
  }

  const leveled = integratedLoudness(energies.map((e, i) => e * 10 ** (gains[i] / 10)));
  const shift = Math.min(MAX_BOOST, target - leveled);
  return gains.map((g) => g + shift);
}

/** A 100 ms-onként megadott erősítést simán átúsztatva alkalmazza. */
export class Gain implements Stage {
  private position = 0;

  constructor(private readonly gains: Float32Array) {}

  push(block: Pcm): Pcm {
    const last = this.gains.length - 1;
    const length = block[0].length;
    const out: Pcm = [new Float32Array(length), new Float32Array(length)];
    for (let i = 0; i < length; i++) {
      const x = (this.position + i) / HOP;
      const k = Math.min(Math.floor(x), last);
      const next = Math.min(k + 1, last);
      const db = this.gains[k] + (this.gains[next] - this.gains[k]) * Math.min(1, x - k);
      const g = Math.exp(db * 0.11512925464970228);
      out[0][i] = block[0][i] * g;
      out[1][i] = block[1][i] * g;
    }
    this.position += length;
    return out;
  }

  flush(): Pcm {
    return [new Float32Array(0), new Float32Array(0)];
  }
}
