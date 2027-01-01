import { RATE } from './loudness';
import { silence, type Pcm, type Stage } from './pcm';

interface Coefficients { b0: number; b1: number; b2: number; a1: number; a2: number }

/** Másodfokú szűrők Robert Bristow-Johnson képletei szerint. */
function design(type: 'high' | 'lowShelf' | 'peak', hz: number, q: number, db = 0): Coefficients {
  const w = (2 * Math.PI * hz) / RATE;
  const [c, alpha, a] = [Math.cos(w), Math.sin(w) / (2 * q), 10 ** (db / 40)];
  let [b0, b1, b2, a0, a1, a2] = [0, 0, 0, 1, 0, 0];
  if (type === 'high') [b0, b1, b2, a0, a1, a2] = [(1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + alpha, -2 * c, 1 - alpha];
  else if (type === 'peak') [b0, b1, b2, a0, a1, a2] = [1 + alpha * a, -2 * c, 1 - alpha * a, 1 + alpha / a, -2 * c, 1 - alpha / a];
  else {
    const s = 2 * Math.sqrt(a) * alpha;
    [b0, b1, b2] = [a * (a + 1 - (a - 1) * c + s), 2 * a * (a - 1 - (a + 1) * c), a * (a + 1 - (a - 1) * c - s)];
    [a0, a1, a2] = [a + 1 + (a - 1) * c + s, -2 * (a - 1 + (a + 1) * c), a + 1 + (a - 1) * c - s];
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

/** Egy csatorna egy szűrőjének állapota. */
class Filter {
  private z1 = 0;
  private z2 = 0;
  constructor(private readonly c: Coefficients) {}
  run(x: number): number {
    const { b0, b1, b2, a1, a2 } = this.c;
    const y = b0 * x + this.z1;
    this.z1 = b1 * x - a1 * y + this.z2;
    this.z2 = b2 * x - a2 * y;
    return y;
  }
}

/** Dübörgés ki, kicsi plusz mélyben, kevesebb dobozhang, kicsit több érthetőség. */
const TONE = [design('high', 75, 0.7), design('lowShelf', 210, 0.7, 4.5), design('peak', 330, 1, -2), design('peak', 3800, 0.8, 1.5)];
/** Ebben a sávban figyeljük a sziszegést. */
const HISS = design('high', 5200, 0.8);
/** Ami fölött halkítunk. Elsőfokú szűrő, mert annak alig van fáziseltolása: a kivont rész tényleg kioltódik. */
const SPLIT = 1 - Math.exp((-2 * Math.PI * 3500) / RATE);

const pole = (seconds: number) => Math.exp(-1 / (seconds * RATE));
const [FAST, SLOW] = [pole(0.008), pole(0.14)];
const [HISS_UP, HISS_DOWN] = [pole(0.001), pole(0.05)];
/** A beszéd átlagánál ennyivel halkabb sziszegés még rendben van. */
const HISS_UNDER = 10 ** (-19 / 20);
/** E fölött fogja vissza a hangos részeket, ilyen arányban. */
const OVER = 10 ** (3 / 20);
const RATIO = 2.2;
/** A kompresszor visszafog, ezt pótolja: a beszéd ereje így az eredeti marad. */
const MAKEUP = 10 ** (1.6 / 20);
/** Ki- és bekapcsoláskor (intró, outró) ennyi idő alatt vált. */
const TURN = 240;

/**
 * Teltebb beszédhang: hangszín, sziszegésfogó és enyhe kompresszor, sztereóban együtt. `levelAt` a beszéd átlagos ereje
 * (lineárisan) az adott mintánál; null, ahol nem szabad hozzányúlni.
 */
export class Voice implements Stage {
  private readonly tone = [0, 1].map(() => TONE.map((c) => new Filter(c)));
  private readonly hiss = [0, 1].map(() => new Filter(HISS));
  private readonly under = [0, 0];
  private power = 0;
  private sharp = 0;
  private position = 0;
  private mix = 0;

  constructor(private readonly levelAt: (frame: number) => number | null) {}

  push(block: Pcm): Pcm {
    const length = block[0].length;
    const out = silence(length);
    for (let from = 0; from < length; from += 480) {
      const level = this.levelAt(this.position + from);
      const wanted = level ? 1 : 0;
      for (let i = from; i < Math.min(length, from + 480); i++) {
        const shaped = [0, 0];
        const high = [0, 0];
        for (let ch = 0; ch < 2; ch++) {
          let x = block[ch][i];
          for (const filter of this.tone[ch]) x = filter.run(x);
          shaped[ch] = x;
          high[ch] = this.hiss[ch].run(x);
          this.under[ch] += (x - this.under[ch]) * SPLIT;
        }
        const energy = (shaped[0] ** 2 + shaped[1] ** 2) / 2;
        const sharp = Math.sqrt((high[0] ** 2 + high[1] ** 2) / 2);
        this.power = energy + (this.power - energy) * (energy > this.power ? FAST : SLOW);
        this.sharp = sharp + (this.sharp - sharp) * (sharp > this.sharp ? HISS_UP : HISS_DOWN);
        const base = level ?? 1;
        const loud = Math.sqrt(this.power) / (base * OVER);
        const gain = loud > 1 ? loud ** (1 / RATIO - 1) : 1;
        // Csak a magas részt halkítjuk, a beszéd többi része közben érintetlen.
        const excess = this.sharp / (base * HISS_UNDER);
        const soften = excess > 1 ? 1 - Math.max(0.35, excess ** -0.8) : 0;
        this.mix += Math.max(-1 / TURN, Math.min(1 / TURN, wanted - this.mix));
        for (let ch = 0; ch < 2; ch++) out[ch][i] = block[ch][i] * (1 - this.mix) + (shaped[ch] - (shaped[ch] - this.under[ch]) * soften) * gain * MAKEUP * this.mix;
      }
    }
    this.position += length;
    return out;
  }

  flush(): Pcm {
    return silence(0);
  }
}
