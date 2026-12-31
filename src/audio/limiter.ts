import { silence, type Pcm, type Stage } from './pcm';

/** Előretekintő csúcsfogó: a hirtelen hangos részek nem torzulnak, hanem időben, finoman halkulnak. */
export class Limiter implements Stage {
  private readonly delay: Pcm;
  /** Az ablak legkisebb szükséges erősítése, csökkenő sorban tartva. */
  private readonly queueGain: Float32Array;
  private readonly queueAt: Float64Array;
  private head = 0;
  private size = 0;
  private readonly box: Float32Array;
  private boxSum: number;
  private envelope = 1;
  private n = 0;

  constructor(private readonly ceiling: number, private readonly window: number, private readonly release: number) {
    this.delay = silence(window);
    this.queueGain = new Float32Array(window + 1);
    this.queueAt = new Float64Array(window + 1);
    this.box = new Float32Array(window).fill(1);
    this.boxSum = window;
  }

  push(block: Pcm): Pcm {
    return this.process(block, block[0].length);
  }

  flush(): Pcm {
    return this.process(silence(this.window - 1), this.window - 1);
  }

  private process(block: Pcm, length: number): Pcm {
    const { window, ceiling, delay, box, queueAt, queueGain } = this;
    const capacity = window + 1;
    const latency = window - 1;
    const skip = Math.min(length, Math.max(0, latency - this.n));
    const out = silence(length - skip);
    for (let i = 0; i < length; i++) {
      const left = block[0][i];
      const right = block[1][i];
      const peak = Math.max(Math.abs(left), Math.abs(right));
      const need = peak > ceiling ? ceiling / peak : 1;

      while (this.size > 0 && queueGain[(this.head + this.size - 1) % capacity] >= need) this.size--;
      const slot = (this.head + this.size) % capacity;
      queueGain[slot] = need;
      queueAt[slot] = this.n;
      this.size++;
      if (queueAt[this.head] <= this.n - window) {
        this.head = (this.head + 1) % capacity;
        this.size--;
      }
      // Azonnal lehúz, lassan enged vissza; az átlagolás teszi simává, és a csúcsnál épp a kellő szintre ér.
      this.envelope = Math.min(queueGain[this.head], this.envelope + (1 - this.envelope) * this.release);
      const at = this.n % window;
      this.boxSum += this.envelope - box[at];
      box[at] = this.envelope;
      const gain = this.boxSum / window;

      delay[0][at] = left;
      delay[1][at] = right;
      if (i >= skip) {
        const from = (this.n + 1) % window; // a legrégebbi minta: latency-vel korábbi
        out[0][i - skip] = Math.max(-ceiling, Math.min(ceiling, delay[0][from] * gain));
        out[1][i - skip] = Math.max(-ceiling, Math.min(ceiling, delay[1][from] * gain));
      }
      this.n++;
    }
    return out;
  }
}
