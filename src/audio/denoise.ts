import { Fft } from './fft';
import { silence, type Pcm, type Stage } from './pcm';

const SIZE = 2048;
const HOP = SIZE / 2;
const BINS = SIZE / 2 + 1;

const WINDOW = Float32Array.from({ length: SIZE }, (_, i) => Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE)));

/**
 * Átlapolt keretekre bontás. A két csatorna egy komplex FFT valós és képzetes része,
 * így egy menetben elkészül mindkettő, és közös erősítést kapnak: a sztereó kép nem mozdul el.
 */
abstract class Framer {
  protected readonly re = new Float32Array(SIZE);
  protected readonly im = new Float32Array(SIZE);
  protected readonly power = new Float32Array(BINS);
  protected readonly fft = new Fft(SIZE);
  /** Az első keret a jel eleje előtt kezdődik, hogy a széleken is teljes legyen az átlapolás. */
  private readonly history: Pcm = silence(SIZE);
  private filled = SIZE - HOP;

  protected abstract frame(): void;

  protected feed(block: Pcm) {
    const length = block[0].length;
    for (let i = 0; i < length;) {
      const count = Math.min(SIZE - this.filled, length - i);
      for (let ch = 0; ch < 2; ch++) this.history[ch].set(block[ch].subarray(i, i + count), this.filled);
      this.filled += count;
      i += count;
      if (this.filled < SIZE) continue;

      for (let k = 0; k < SIZE; k++) {
        this.re[k] = this.history[0][k] * WINDOW[k];
        this.im[k] = this.history[1][k] * WINDOW[k];
      }
      this.fft.run(this.re, this.im);
      for (let k = 0; k < BINS; k++) {
        const m = (SIZE - k) % SIZE;
        this.power[k] = this.re[k] ** 2 + this.im[k] ** 2 + this.re[m] ** 2 + this.im[m] ** 2;
      }
      this.frame();
      for (const channel of this.history) channel.copyWithin(0, HOP);
      this.filled = SIZE - HOP;
    }
  }
}

const LEVELS = 160; // 1 dB-es lépések
const toLevel = (power: number) => Math.min(LEVELS - 1, Math.max(0, Math.round(10 * Math.log10(power + 1e-12) + 110)));

/**
 * Megtanulja az állandó háttérzajt. Minden frekvencián azt a szintet keresi, ami alá a hang csak
 * ritkán megy: a beszéd szünetekkel van tele, a ventilátor zúgása viszont mindig ott van.
 */
export class NoiseProfiler extends Framer {
  private readonly counts = new Uint32Array(BINS * LEVELS);
  private readonly smooth = new Float32Array(BINS);
  private frames = 0;
  private run = 0;

  add(block: Pcm) {
    this.feed(block);
  }

  protected frame() {
    let sum = 0;
    for (let k = 0; k < BINS; k++) sum += this.power[k];
    if (sum < 1e-7) { // a digitális csend nem zaj
      this.run = 0;
      return;
    }
    const keep = this.run === 0 ? 0 : 0.65;
    for (let k = 0; k < BINS; k++) this.smooth[k] = keep * this.smooth[k] + (1 - keep) * this.power[k];
    if (++this.run < 4) return;
    this.frames++;
    for (let k = 0; k < BINS; k++) this.counts[k * LEVELS + toLevel(this.smooth[k])]++;
  }

  /** A zaj átlagos teljesítménye frekvenciánként, vagy null, ha nem volt mit mérni. */
  result(): Float32Array | null {
    if (this.frames < 20) return null;
    const noise = new Float32Array(BINS);
    for (let k = 0; k < BINS; k++) {
      let left = this.frames * 0.12;
      let level = 0;
      while (level < LEVELS - 1 && (left -= this.counts[k * LEVELS + level]) > 0) level++;
      // Az alsó tizedekből az átlagra következtetünk: véletlen zajnál ez nagyjából 2 dB.
      noise[k] = 10 ** ((level - 110 + 2) / 10);
    }
    return noise;
  }
}

/** Ennél jobban nem halkítjuk a zajt, mert a teljes csend természetellenes. */
const FLOOR = 10 ** (-20 / 20);

export class Denoiser extends Framer implements Stage {
  private readonly tail: Pcm = silence(SIZE);
  private readonly previous = new Float32Array(BINS);
  private readonly gain = new Float32Array(BINS);
  private out: Pcm[] = [];
  private received = 0;
  private emitted = 0;
  /** Az első keretek még a jel eleje elé esnek. */
  private skip = SIZE - HOP;
  private position = -(SIZE - HOP);

  /** `noiseAt`: a megadott mintánál (a kész hang idejében) érvényes zajprofil. */
  constructor(private readonly noiseAt: (frame: number) => Float32Array | null) {
    super();
  }

  push(block: Pcm): Pcm {
    this.received += block[0].length;
    this.feed(block);
    return this.take();
  }

  flush(): Pcm {
    this.feed(silence(SIZE));
    return this.take();
  }

  private take(): Pcm {
    const pieces = this.out;
    this.out = [];
    const available = pieces.reduce((n, p) => n + p[0].length, 0);
    const wanted = Math.min(available, this.received - this.emitted);
    const result = silence(wanted);
    let at = 0;
    for (const piece of pieces) {
      const count = Math.min(piece[0].length, wanted - at);
      if (count <= 0) break;
      for (let ch = 0; ch < 2; ch++) result[ch].set(piece[ch].subarray(0, count), at);
      at += count;
    }
    this.emitted += wanted;
    return result;
  }

  protected frame() {
    const { re, im, power, previous, gain, tail } = this;
    const noise = this.noiseAt(this.position + SIZE / 2);
    this.position += HOP;

    if (noise) {
      for (let k = 0; k < BINS; k++) {
        const snr = power[k] / (noise[k] + 1e-12);
        // Az előző keretet is figyelembe vesszük, különben a zajból csilingelés maradna.
        const estimate = 0.9 * previous[k] + 0.1 * Math.max(snr - 1, 0);
        const g = estimate / (1 + estimate);
        previous[k] = g * g * snr;
        gain[k] = Math.max(g, FLOOR);
      }
      for (let k = 0; k < BINS; k++) {
        const g = 0.25 * gain[Math.max(k - 1, 0)] + 0.5 * gain[k] + 0.25 * gain[Math.min(k + 1, BINS - 1)];
        re[k] *= g;
        im[k] *= g;
        if (k > 0 && k < BINS - 1) {
          re[SIZE - k] *= g;
          im[SIZE - k] *= g;
        }
      }
    }
    this.fft.run(re, im, true);

    const scale = 1 / SIZE;
    for (let k = 0; k < SIZE; k++) {
      tail[0][k] += re[k] * WINDOW[k] * scale;
      tail[1][k] += im[k] * WINDOW[k] * scale;
    }
    if (this.skip > 0) this.skip -= HOP;
    else this.out.push([tail[0].slice(0, HOP), tail[1].slice(0, HOP)]);
    for (const channel of tail) {
      channel.copyWithin(0, HOP);
      channel.fill(0, SIZE - HOP);
    }
  }
}
