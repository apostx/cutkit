/** Helyben számoló, kettőhatvány méretű komplex FFT (4-es alapú lépésekkel). Az inverz nincs normálva. */
export class Fft {
  private readonly cos: Float32Array;
  private readonly sin: Float32Array;
  private readonly swaps: Uint32Array;

  constructor(readonly size: number) {
    this.cos = new Float32Array(size);
    this.sin = new Float32Array(size);
    for (let i = 0; i < size; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / size);
      this.sin[i] = Math.sin((2 * Math.PI * i) / size);
    }
    const bits = Math.log2(size);
    const swaps: number[] = [];
    for (let i = 0; i < size; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
      if (r > i) swaps.push(i, r);
    }
    this.swaps = Uint32Array.from(swaps);
  }

  run(re: Float32Array, im: Float32Array, inverse = false) {
    // Az inverz ugyanaz, felcserélt valós és képzetes résszel.
    if (inverse) this.forward(im, re);
    else this.forward(re, im);
  }

  private forward(re: Float32Array, im: Float32Array) {
    const { size, cos, sin, swaps } = this;
    for (let s = 0; s < swaps.length; s += 2) {
      const i = swaps[s];
      const j = swaps[s + 1];
      const r = re[i]; re[i] = re[j]; re[j] = r;
      const m = im[i]; im[i] = im[j]; im[j] = m;
    }
    let half = 1;
    if (Math.log2(size) % 2 === 1) {
      for (let a = 0; a < size; a += 2) {
        const r = re[a + 1];
        const m = im[a + 1];
        re[a + 1] = re[a] - r;
        im[a + 1] = im[a] - m;
        re[a] += r;
        im[a] += m;
      }
      half = 2;
    }
    // Két kettes lépés egyben: kevesebb memóriaolvasás.
    for (; half < size; half *= 4) {
      const step = size / (4 * half);
      for (let k = 0; k < half; k++) {
        const c1 = cos[k * step];
        const s1 = -sin[k * step];
        const c2 = cos[2 * k * step];
        const s2 = -sin[2 * k * step];
        const c3 = c1 * c2 - s1 * s2;
        const s3 = c1 * s2 + s1 * c2;
        for (let a = k; a < size; a += 4 * half) {
          const b = a + half;
          const c = b + half;
          const d = c + half;
          const br = re[b] * c2 - im[b] * s2;
          const bi = re[b] * s2 + im[b] * c2;
          const cr = re[c] * c1 - im[c] * s1;
          const ci = re[c] * s1 + im[c] * c1;
          const dr = re[d] * c3 - im[d] * s3;
          const di = re[d] * s3 + im[d] * c3;
          const pr = re[a] + br;
          const pi = im[a] + bi;
          const qr = re[a] - br;
          const qi = im[a] - bi;
          const ur = cr + dr;
          const ui = ci + di;
          const vr = cr - dr;
          const vi = ci - di;
          re[a] = pr + ur;
          im[a] = pi + ui;
          re[c] = pr - ur;
          im[c] = pi - ui;
          re[b] = qr + vi;
          im[b] = qi - vr;
          re[d] = qr - vi;
          im[d] = qi + vr;
        }
      }
    }
  }
}
