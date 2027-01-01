import type { InferenceSession, Tensor } from 'onnxruntime-web/wasm';

/** Egy arc a képen. A hely és a méret a kép szélességének és magasságának arányában. */
export interface Face {
  /** A közepe. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** 0–1: mennyire biztos. */
  score: number;
  /** Jobb szem, bal szem, orr, jobb és bal szájzug; x, y párok. */
  marks: number[];
}

/** RGBA képpontok, mint az ImageData. */
export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export type Runtime = {
  InferenceSession: { create(data: Uint8Array, options?: InferenceSession.SessionOptions): Promise<InferenceSession> };
  Tensor: typeof Tensor;
};

const STRIDES = [8, 16, 32];
/** A két egymást fedő találat közül a gyengébb kiesik. */
const OVERLAP = 0.3;

/** Ekkora képen keresünk: a hosszabb oldal 640, mindkettő 32 többszöröse. Így a kép szélességének kb. 2%-ánál nagyobb arcokat találja meg. */
export function searchSize(width: number, height: number, longest = 640): { width: number; height: number } {
  const scale = longest / Math.max(width, height);
  const fit = (n: number) => Math.max(32, Math.round((n * scale) / 32) * 32);
  return { width: fit(width), height: fit(height) };
}

function overlap(a: Face, b: Face): number {
  const w = Math.min(a.x + a.width / 2, b.x + b.width / 2) - Math.max(a.x - a.width / 2, b.x - b.width / 2);
  const h = Math.min(a.y + a.height / 2, b.y + b.height / 2) - Math.max(a.y - a.height / 2, b.y - b.height / 2);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / (a.width * a.height + b.width * b.height - w * h);
}

/** Arckereső: YuNet (Shiqi Yu, MIT-licenc), tetszőleges képméretre átírt bemenettel. */
export class FaceDetector {
  private constructor(private readonly runtime: Runtime, private readonly session: InferenceSession) {}

  static async load(runtime: Runtime, model: Uint8Array): Promise<FaceDetector> {
    return new FaceDetector(runtime, await runtime.InferenceSession.create(model, { executionProviders: ['wasm'] }));
  }

  /** A kép oldalai 32 többszörösei legyenek (`searchSize`). */
  async find({ data, width, height }: Pixels, least = 0.6): Promise<Face[]> {
    const size = width * height;
    const input = new Float32Array(3 * size);
    for (let i = 0; i < size; i++) {
      input[i] = data[4 * i + 2];
      input[i + size] = data[4 * i + 1];
      input[i + 2 * size] = data[4 * i];
    }
    const out = await this.session.run({ input: new this.runtime.Tensor('float32', input, [1, 3, height, width]) });
    const read = (name: string) => out[name].data as Float32Array;
    const found: Face[] = [];
    for (const stride of STRIDES) {
      const [cls, obj, box, points] = ['cls', 'obj', 'bbox', 'kps'].map((name) => read(`${name}_${stride}`));
      const columns = width / stride;
      for (let i = 0; i < cls.length; i++) {
        const score = Math.sqrt(Math.min(1, Math.max(0, cls[i])) * Math.min(1, Math.max(0, obj[i])));
        if (score < least) continue;
        const [column, row] = [i % columns, Math.floor(i / columns)];
        found.push({
          x: ((column + box[4 * i]) * stride) / width, y: ((row + box[4 * i + 1]) * stride) / height,
          width: (Math.exp(box[4 * i + 2]) * stride) / width, height: (Math.exp(box[4 * i + 3]) * stride) / height,
          score,
          marks: Array.from({ length: 10 }, (_, k) => ((k % 2 ? row : column) + points[10 * i + k]) * stride / (k % 2 ? height : width)),
        });
      }
    }
    const kept: Face[] = [];
    for (const face of found.sort((a, b) => b.score - a.score)) if (kept.every((other) => overlap(face, other) <= OVERLAP)) kept.push(face);
    return kept;
  }
}

/** Ide kerülnek az arc pontjai a 112×112-es képen, amit az azonosító vár. */
const TEMPLATE = [38.2946, 51.6963, 73.5318, 51.5014, 56.0252, 71.7366, 41.5493, 92.3655, 70.7299, 92.2041];
const CHIP = 112;

/** Forgatás, nagyítás és eltolás, ami az arc pontjait a legkisebb hibával a mintára viszi. */
function alignment(marks: readonly number[], width: number, height: number) {
  const from = marks.map((v, i) => v * (i % 2 ? height : width));
  const center = (list: readonly number[], axis: number) => [0, 1, 2, 3, 4].reduce((sum, i) => sum + list[2 * i + axis], 0) / 5;
  const [fx, fy, tx, ty] = [center(from, 0), center(from, 1), center(TEMPLATE, 0), center(TEMPLATE, 1)];
  let [a, b, norm] = [0, 0, 0];
  for (let i = 0; i < 5; i++) {
    const [x, y, u, v] = [from[2 * i] - fx, from[2 * i + 1] - fy, TEMPLATE[2 * i] - tx, TEMPLATE[2 * i + 1] - ty];
    a += x * u + y * v;
    b += x * v - y * u;
    norm += x * x + y * y;
  }
  [a, b] = [a / norm, b / norm];
  return { a, b, x: tx - a * fx + b * fy, y: ty - b * fx - a * fy };
}

/** Kiegyenesített arckép. */
export function faceChip({ data, width, height }: Pixels, face: Pick<Face, 'marks'>): Uint8ClampedArray {
  const { a, b, x, y } = alignment(face.marks, width, height);
  const scale = a * a + b * b;
  const chip = new Uint8ClampedArray(CHIP * CHIP * 4);
  for (let v = 0; v < CHIP; v++) {
    for (let u = 0; u < CHIP; u++) {
      const sx = Math.min(width - 1.001, Math.max(0, (a * (u - x) + b * (v - y)) / scale));
      const sy = Math.min(height - 1.001, Math.max(0, (a * (v - y) - b * (u - x)) / scale));
      const [x0, y0] = [Math.floor(sx), Math.floor(sy)];
      const [fx, fy] = [sx - x0, sy - y0];
      const at = 4 * (y0 * width + x0);
      for (let c = 0; c < 4; c++) {
        const top = data[at + c] * (1 - fx) + data[at + 4 + c] * fx;
        const bottom = data[at + 4 * width + c] * (1 - fx) + data[at + 4 * width + 4 + c] * fx;
        chip[4 * (v * CHIP + u) + c] = top * (1 - fy) + bottom * fy;
      }
    }
  }
  return chip;
}

/**
 * Megmondja, két arc mennyire hasonlít: SFace (Yaoyao Zhong, Apache 2.0). Csak arra használjuk, hogy egy videón belül
 * az ugyanahhoz az emberhez tartozó részek egy bélyegkép alá kerüljenek; a számok nem kerülnek mentésre.
 */
export class FaceMatcher {
  private constructor(private readonly runtime: Runtime, private readonly session: InferenceSession) {}

  static async load(runtime: Runtime, model: Uint8Array): Promise<FaceMatcher> {
    return new FaceMatcher(runtime, await runtime.InferenceSession.create(model, { executionProviders: ['wasm'] }));
  }

  /** Egységnyi hosszú vektor; két arc hasonlósága a szorzatuk. */
  async print(chip: Uint8ClampedArray): Promise<Float32Array> {
    const size = CHIP * CHIP;
    const input = new Float32Array(3 * size);
    for (let i = 0; i < size; i++) for (let c = 0; c < 3; c++) input[i + c * size] = chip[4 * i + c];
    const out = await this.session.run({ [this.session.inputNames[0]]: new this.runtime.Tensor('float32', input, [1, 3, CHIP, CHIP]) });
    const print = Float32Array.from(out[this.session.outputNames[0]].data as Float32Array);
    const length = Math.hypot(...print) || 1;
    return print.map((v) => v / length);
  }
}

export const likeness = (a: Float32Array, b: Float32Array) => a.reduce((sum, v, i) => sum + v * b[i], 0);
