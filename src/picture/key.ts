import { startProgram } from './renderer';

/** Zöld (vagy kék) háttér cseréje. */
export interface KeySettings {
  /** A háttér színe, 0–1. */
  color: [number, number, number];
  /** Mennyit vegyen ki, 0–1. */
  strength: number;
}

/** A színezet két tengelye, világosság nélkül (BT.709). */
const chroma = (r: number, g: number, b: number): [number, number] => [-0.1146 * r - 0.3854 * g + 0.5 * b, 0.5 * r - 0.4542 * g - 0.0458 * b];

/** A háttér színének ennyire kell élénknek lennie. */
const VIVID = 0.07;

/** Megkeresi a háttér színét a kép szélein: a leggyakoribb élénk zöld vagy kék. Null, ha nincs ilyen. */
export function findKeyColor(rgba: Uint8ClampedArray, width: number, height: number): [number, number, number] | null {
  const bins = new Map<number, { count: number; sum: [number, number, number] }>();
  let edge = 0;
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      // Alul többnyire már a beszélő van.
      if (x > width * 0.15 && x < width * 0.85 && y > height * 0.15) continue;
      edge++;
      const i = 4 * (y * width + x);
      const [r, g, b] = [rgba[i] / 255, rgba[i + 1] / 255, rgba[i + 2] / 255];
      const [u, v] = chroma(r, g, b);
      if (Math.hypot(u, v) < VIVID || r > Math.max(g, b)) continue;
      const key = Math.round(u * 20) * 100 + Math.round(v * 20);
      const bin = bins.get(key) ?? { count: 0, sum: [0, 0, 0] };
      bin.count++;
      bin.sum = [bin.sum[0] + r, bin.sum[1] + g, bin.sum[2] + b];
      bins.set(key, bin);
    }
  }
  const best = [...bins.values()].sort((a, b) => b.count - a.count)[0];
  return best && best.count > edge * 0.12 ? [best.sum[0] / best.count, best.sum[1] / best.count, best.sum[2] / best.count] : null;
}

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D frame, back;
uniform vec3 key;
uniform vec2 edge, texel;
in vec2 uv;
out vec4 color;
vec2 chroma(vec3 c) { return vec2(dot(c, vec3(-0.1146, -0.3854, 0.5)), dot(c, vec3(0.5, -0.4542, -0.0458))); }
void main() {
  vec3 c = texture(frame, uv).rgb;
  // A videóban a szín feleakkora felbontású, ezért a szomszédokkal együtt nézzük.
  vec2 near = chroma(c) * 2.0;
  for (int i = 0; i < 4; i++) near += chroma(texture(frame, uv + texel * vec2(float(i / 2 * 2 - 1), float(i % 2 * 2 - 1))).rgb);
  near /= 6.0;
  vec2 wanted = chroma(key);
  float size = length(wanted);
  vec2 along = wanted / size;
  // 1 = pont a háttér színe, 0 = semleges; az árnyékos háttér is ezen az egyenesen van, csak közelebb a nullához.
  float same = dot(near, along) / size;
  float off = abs(near.x * along.y - near.y * along.x) / size;
  float behind = smoothstep(edge.x, edge.y, same - 0.9 * off);
  // A beszélőre vetülő színt is kivesszük.
  float spill = max(0.0, dot(chroma(c), along));
  vec2 cut = along * spill;
  vec3 clean = clamp(c - vec3(1.5748 * cut.y, -0.1873 * cut.x - 0.4681 * cut.y, 1.8556 * cut.x), 0.0, 1.0);
  color = vec4(mix(clean, texture(back, uv).rgb, behind), 1.0);
}`;

export class KeyPainter {
  readonly canvas: OffscreenCanvas;
  private readonly gl: WebGL2RenderingContext;
  private readonly uniform: (name: string) => WebGLUniformLocation | null;

  constructor(private readonly width: number, private readonly height: number) {
    const { canvas, gl, uniform } = startProgram(width, height, FRAGMENT, ['frame', 'back', 'key', 'edge', 'texel']);
    this.canvas = canvas;
    this.gl = gl;
    this.uniform = uniform;
    gl.uniform1i(uniform('frame'), 0);
    gl.uniform1i(uniform('back'), 1);
  }

  set back(image: ImageBitmap | OffscreenCanvas) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.activeTexture(gl.TEXTURE0);
  }

  draw(source: OffscreenCanvas | HTMLCanvasElement, { color, strength }: KeySettings): OffscreenCanvas {
    const { gl, uniform } = this;
    if (gl.isContextLost()) throw new Error('A grafikus gyorsítás megszakadt. Próbáld újra.');
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    const low = 0.62 - 0.55 * strength;
    gl.uniform3f(uniform('key'), ...color);
    gl.uniform2f(uniform('edge'), low, low + 0.28);
    gl.uniform2f(uniform('texel'), 1.5 / this.width, 1.5 / this.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return this.canvas;
  }

  close() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

/** Az új háttér a videó méretében: egy szín, vagy egy kép, ami kitölti a keretet. */
export function paintBack(back: string | ImageBitmap, width: number, height: number): OffscreenCanvas {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { alpha: false })!;
  if (typeof back === 'string') {
    context.fillStyle = back;
    context.fillRect(0, 0, width, height);
  } else {
    const scale = Math.max(width / back.width, height / back.height);
    const [w, h] = [back.width * scale, back.height * scale];
    context.imageSmoothingQuality = 'high';
    context.drawImage(back, (width - w) / 2, (height - h) / 2, w, h);
  }
  return canvas;
}
