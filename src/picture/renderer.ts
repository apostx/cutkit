import type { Look } from '../model/looks';
import type { Cube } from '../model/lut';
import type { Correction } from './correction';

const VERTEX = `#version 300 es
out vec2 uv;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0;
  uv = vec2(corner.x, 1.0 - corner.y);
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`;

/** Ugyanaz a számítás, mint az applyCorrection (correction.ts). */
const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D frame;
uniform vec3 gain;
uniform vec2 range;
uniform vec3 view;
uniform float gamma, contrast, saturation;
uniform mat3 look;
uniform vec3 lift;
uniform highp sampler3D cube;
uniform float cubeSize;
in vec2 uv;
out vec4 color;
void main() {
  vec3 c = clamp((texture(frame, view.xy + uv * view.z).rgb * gain - range.x) / (range.y - range.x), 0.0, 1.0);
  c = pow(c, vec3(gamma));
  c += (c * c * (3.0 - 2.0 * c) - c) * contrast;
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float chroma = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  c = luma + (c - luma) * (1.0 + (saturation - 1.0) * (1.0 - chroma));
  c = clamp(look * clamp(c, 0.0, 1.0) + lift, 0.0, 1.0);
  if (cubeSize > 1.0) c = texture(cube, c * (cubeSize - 1.0) / cubeSize + 0.5 / cubeSize).rgb;
  color = vec4(c, 1.0);
}`;

/** A képnek ez a része tölti ki a kimenetet, 0–1 között. */
export interface View {
  left: number;
  top: number;
  size: number;
}
export const WHOLE: View = { left: 0, top: 0, size: 1 };

/** Egy teljes képre futó árnyaló előkészítése; a 0. és az 1. textúrahely is kész a képek fogadására. Az `also` további árnyalót készít ugyanide. */
export function startProgram(width: number, height: number, fragment: string, names: readonly string[]) {
  const canvas = new OffscreenCanvas(width, height);
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false });
  if (!gl) throw new Error('Az ehhez szükséges grafikus gyorsítás ezen az eszközön nem érhető el.');
  const also = (source: string, wanted: readonly string[]) => {
    const program = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, source]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`A képfeldolgozás nem indult el: ${gl.getProgramInfoLog(program)}`);
    const locations = new Map(wanted.map((name) => [name, gl.getUniformLocation(program, name)]));
    return { use: () => gl.useProgram(program), uniform: (name: string) => locations.get(name)! };
  };
  const main = also(fragment, names);
  main.use();
  let texture!: WebGLTexture;
  for (const unit of [gl.TEXTURE1, gl.TEXTURE0]) {
    gl.activeTexture(unit);
    texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    for (const [key, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ]) gl.texParameteri(gl.TEXTURE_2D, key, value);
  }
  gl.viewport(0, 0, width, height);
  return { canvas, gl, ...main, also, texture };
}

/** A javítást és a közelítést a grafikus kártya végzi, ezért 4K-ban sem ez a szűk keresztmetszet. */
export class PictureRenderer {
  readonly canvas: OffscreenCanvas;
  private readonly gl: WebGL2RenderingContext;
  private readonly uniform: (name: string) => WebGLUniformLocation | null;

  constructor(width: number, height: number) {
    const { canvas, gl, uniform } = startProgram(width, height, FRAGMENT, ['gain', 'range', 'view', 'gamma', 'contrast', 'saturation', 'look', 'lift', 'cube', 'cubeSize']);
    this.canvas = canvas;
    this.gl = gl;
    this.uniform = uniform;
    // A háromdimenziós kockának saját helye van, akkor is, ha épp nincs: két különböző fajta textúra nem osztozhat egyen.
    gl.uniform1i(uniform('cube'), 3);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_3D, gl.createTexture());
    for (const key of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, key, gl.LINEAR);
    for (const key of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, key, gl.CLAMP_TO_EDGE);
    gl.activeTexture(gl.TEXTURE0);
  }

  private cube: Cube | null = null;
  private load(cube: Cube | null) {
    const { gl } = this;
    if (cube && cube !== this.cube) {
      gl.activeTexture(gl.TEXTURE3);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, cube.size, cube.size, cube.size, 0, gl.RGB, gl.UNSIGNED_BYTE, cube.data);
      gl.activeTexture(gl.TEXTURE0);
      this.cube = cube;
    }
    gl.uniform1f(this.uniform('cubeSize'), cube?.size ?? 0);
  }

  private static able: boolean | null = null;

  /** Egyszer próbáljuk ki: minden próba új kapcsolat a videókártyával, és azokból a böngésző csak keveset tart életben. */
  static supported(): boolean {
    if (PictureRenderer.able !== null) return PictureRenderer.able;
    try {
      const gl = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1).getContext('webgl2') : null;
      PictureRenderer.able = gl !== null;
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      PictureRenderer.able = false;
    }
    return PictureRenderer.able;
  }

  /** A kész kép a közös vászonra kerül; a következő hívás felülírja. */
  draw(source: VideoFrame | OffscreenCanvas | HTMLCanvasElement, c: Correction, view = WHOLE, look: Look | null = null): OffscreenCanvas {
    const { gl, uniform } = this;
    if (gl.isContextLost()) throw new Error('A grafikus gyorsítás megszakadt. Próbáld újra, vagy kapcsold ki a képjavítást és a vágások elrejtését.');
    this.load(look?.cube ?? null);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.uniform3f(uniform('gain'), ...c.gain);
    gl.uniform2f(uniform('range'), c.black, c.white);
    gl.uniform3f(uniform('view'), view.left, view.top, view.size);
    gl.uniform1f(uniform('gamma'), c.gamma);
    gl.uniform1f(uniform('contrast'), c.contrast);
    gl.uniform1f(uniform('saturation'), c.saturation);
    const m = look?.matrix ?? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
    gl.uniformMatrix3fv(uniform('look'), false, [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]]); // oszloponként
    gl.uniform3f(uniform('lift'), m[3], m[7], m[11]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return this.canvas;
  }

  close() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
