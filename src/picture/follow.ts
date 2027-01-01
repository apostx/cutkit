import { Fft } from '../audio/fft';

/** Szürke kép, soronként, 0–255. */
export interface Gray {
  data: Float32Array;
  width: number;
  height: number;
}

/** A követett téglalap képpontban: a közepe és a mérete. */
export interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
}

const SIZE = 64;
/** A tárgy körül ennyiszeres területet néz: ennyit mozdulhat el két kocka között. */
const AROUND = 2;
/** Ilyen gyorsan tanulja az új kinézetet. */
const LEARN = 0.075;
const SCALES = [1, 0.97, 1.03];
/** A választ adó csúcs ennyiszer emelkedjen ki a környezetéből; alatta bizonytalan. */
export const SURE = 7;

export function toGray(rgba: Uint8ClampedArray, width: number, height: number): Gray {
  const data = new Float32Array(width * height);
  for (let i = 0; i < data.length; i++) data[i] = 0.299 * rgba[4 * i] + 0.587 * rgba[4 * i + 1] + 0.114 * rgba[4 * i + 2];
  return { data, width, height };
}

const fft = new Fft(SIZE);
/** Kétdimenziós Fourier-transzformáció helyben; az inverz nincs normálva. */
function transform(re: Float32Array, im: Float32Array, inverse = false) {
  for (let y = 0; y < SIZE; y++) fft.run(re.subarray(y * SIZE, (y + 1) * SIZE), im.subarray(y * SIZE, (y + 1) * SIZE), inverse);
  const [r, i] = [new Float32Array(SIZE), new Float32Array(SIZE)];
  for (let x = 0; x < SIZE; x++) {
    for (let y = 0; y < SIZE; y++) [r[y], i[y]] = [re[y * SIZE + x], im[y * SIZE + x]];
    fft.run(r, i, inverse);
    for (let y = 0; y < SIZE; y++) [re[y * SIZE + x], im[y * SIZE + x]] = [r[y], i[y]];
  }
}

const HANN = Float32Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / SIZE));
/** A kívánt válasz: egyetlen éles csúcs középen. */
const WANTED = (() => {
  const [re, im] = [new Float32Array(SIZE * SIZE), new Float32Array(SIZE * SIZE)];
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) re[y * SIZE + x] = Math.exp(-((x - SIZE / 2) ** 2 + (y - SIZE / 2) ** 2) / (2 * 2.2 ** 2));
  transform(re, im);
  return { re, im };
})();

/** A terület képe 64×64-ben, megvilágítástól függetlenítve, a szélei felé elhalványítva. */
function patch({ data, width, height }: Gray, { x, y, width: w, height: h }: Region, scale: number) {
  const [re, im] = [new Float32Array(SIZE * SIZE), new Float32Array(SIZE * SIZE)];
  const [stepX, stepY] = [(w * AROUND * scale) / SIZE, (h * AROUND * scale) / SIZE];
  let sum = 0;
  for (let v = 0; v < SIZE; v++) {
    const sy = Math.min(height - 1.001, Math.max(0, y + (v + 0.5 - SIZE / 2) * stepY - 0.5));
    const [y0, fy] = [Math.floor(sy), sy % 1];
    for (let u = 0; u < SIZE; u++) {
      const sx = Math.min(width - 1.001, Math.max(0, x + (u + 0.5 - SIZE / 2) * stepX - 0.5));
      const [x0, fx] = [Math.floor(sx), sx % 1];
      const at = y0 * width + x0;
      const value = (data[at] * (1 - fx) + data[at + 1] * fx) * (1 - fy) + (data[at + width] * (1 - fx) + data[at + width + 1] * fx) * fy;
      sum += re[v * SIZE + u] = Math.log(value + 1);
    }
  }
  const mean = sum / re.length;
  let spread = 0;
  for (const value of re) spread += (value - mean) ** 2;
  const scaleBy = 1 / (Math.sqrt(spread / re.length) + 1e-3);
  for (let v = 0; v < SIZE; v++) for (let u = 0; u < SIZE; u++) re[v * SIZE + u] = (re[v * SIZE + u] - mean) * scaleBy * HANN[v] * HANN[u];
  transform(re, im);
  return { re, im };
}

/** Követ egy kijelölt részletet kockáról kockára: korrelációs szűrő, ami menet közben tanulja a kinézetét (MOSSE, 2010). */
export class RegionTracker {
  private readonly topRe = new Float32Array(SIZE * SIZE);
  private readonly topIm = new Float32Array(SIZE * SIZE);
  private readonly bottom = new Float32Array(SIZE * SIZE);

  constructor(frame: Gray, private region: Region) {
    // Pár apró elmozdítással és nagyítással kezd, hogy ne egyetlen kockát tanuljon meg.
    for (const scale of [1, 0.95, 1.05]) this.learn(patch(frame, region, scale), 1 / 3, 1);
  }

  private learn({ re, im }: { re: Float32Array; im: Float32Array }, weight: number, keep: number) {
    for (let i = 0; i < re.length; i++) {
      this.topRe[i] = keep * this.topRe[i] + weight * (WANTED.re[i] * re[i] + WANTED.im[i] * im[i]);
      this.topIm[i] = keep * this.topIm[i] + weight * (WANTED.im[i] * re[i] - WANTED.re[i] * im[i]);
      this.bottom[i] = keep * this.bottom[i] + weight * (re[i] * re[i] + im[i] * im[i]);
    }
  }

  private respond({ re, im }: { re: Float32Array; im: Float32Array }) {
    const [outRe, outIm] = [new Float32Array(re.length), new Float32Array(re.length)];
    for (let i = 0; i < re.length; i++) {
      const below = this.bottom[i] + 0.1;
      outRe[i] = (this.topRe[i] * re[i] - this.topIm[i] * im[i]) / below;
      outIm[i] = (this.topRe[i] * im[i] + this.topIm[i] * re[i]) / below;
    }
    transform(outRe, outIm, true);
    let best = 0;
    for (let i = 1; i < outRe.length; i++) if (outRe[i] > outRe[best]) best = i;
    const [px, py] = [best % SIZE, Math.floor(best / SIZE)];
    let [sum, squares, count] = [0, 0, 0];
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        if (Math.abs(x - px) < 6 && Math.abs(y - py) < 6) continue;
        const value = outRe[y * SIZE + x];
        sum += value;
        squares += value * value;
        count++;
      }
    }
    const mean = sum / count;
    const sure = (outRe[best] - mean) / (Math.sqrt(Math.max(0, squares / count - mean * mean)) + 1e-6);
    // A csúcs helye a szomszédokból, képpontnál finomabban.
    const fine = (a: number, b: number, c: number) => (a + c - 2 * b < -1e-9 ? (0.5 * (a - c)) / (a + c - 2 * b) : 0);
    const at = (x: number, y: number) => outRe[Math.min(SIZE - 1, Math.max(0, y)) * SIZE + Math.min(SIZE - 1, Math.max(0, x))];
    return { sure, dx: px - SIZE / 2 + fine(at(px - 1, py), at(px, py), at(px + 1, py)), dy: py - SIZE / 2 + fine(at(px, py - 1), at(px, py), at(px, py + 1)) };
  }

  /** A következő kocka. `sure` a bizonyosság; ha kicsi, a hely csak tipp. */
  update(frame: Gray): Region & { sure: number } {
    const { region } = this;
    let best = { sure: -1, dx: 0, dy: 0, scale: 1 };
    for (const scale of SCALES) {
      const found = this.respond(patch(frame, region, scale));
      if (found.sure * (scale === 1 ? 1.04 : 1) > best.sure) best = { ...found, scale, sure: found.sure };
    }
    if (best.sure >= SURE * 0.6) {
      const { scale, dx, dy } = best;
      this.region = {
        x: region.x + (dx * region.width * AROUND * scale) / SIZE, y: region.y + (dy * region.height * AROUND * scale) / SIZE,
        width: region.width * scale ** 0.6, height: region.height * scale ** 0.6,
      };
    }
    if (best.sure >= SURE) this.learn(patch(frame, this.region, 1), LEARN, 1 - LEARN);
    return { ...this.region, sure: best.sure };
  }
}
