import { Fft } from './fft';

const SIZE = 960;
const ODD = 15;
const EVEN = 64;

/**
 * 960 pontos komplex FFT: 15 darab 64 pontosból rakja össze (Cooley–Tukey), mert a zajszűrő háló ekkora ablakkal tanult,
 * és ez nem kettőhatvány. Az inverz nincs normálva.
 */
export class Fft960 {
  private readonly fft = new Fft(EVEN);
  private readonly cos = Float64Array.from({ length: SIZE }, (_, i) => Math.cos((2 * Math.PI * i) / SIZE));
  private readonly sin = Float64Array.from({ length: SIZE }, (_, i) => Math.sin((2 * Math.PI * i) / SIZE));
  private readonly partRe = Array.from({ length: ODD }, () => new Float32Array(EVEN));
  private readonly partIm = Array.from({ length: ODD }, () => new Float32Array(EVEN));

  run(re: Float32Array, im: Float32Array, inverse = false) {
    if (inverse) this.forward(im, re);
    else this.forward(re, im);
  }

  private forward(re: Float32Array, im: Float32Array) {
    const { fft, cos, sin, partRe, partIm } = this;
    for (let a = 0; a < ODD; a++) {
      for (let b = 0; b < EVEN; b++) {
        partRe[a][b] = re[a + ODD * b];
        partIm[a][b] = im[a + ODD * b];
      }
      fft.run(partRe[a], partIm[a]);
    }
    for (let k = 0; k < EVEN; k++) {
      for (let m = 0; m < ODD; m++) {
        const out = k + EVEN * m;
        let [sumRe, sumIm] = [0, 0];
        for (let a = 0; a < ODD; a++) {
          const angle = (a * out) % SIZE;
          const [c, s] = [cos[angle], sin[angle]];
          sumRe += partRe[a][k] * c + partIm[a][k] * s;
          sumIm += partIm[a][k] * c - partRe[a][k] * s;
        }
        re[out] = sumRe;
        im[out] = sumIm;
      }
    }
  }
}
