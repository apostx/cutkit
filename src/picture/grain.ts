import { startProgram } from './renderer';

export type GrainStrength = 'soft' | 'strong';
/** A mért zajhoz képest mekkora eltérés számít még zajnak. */
const REACH: Record<GrainStrength, number> = { soft: 1, strong: 1.6 };

/**
 * A kép szemcséjének erőssége (a zaj szórása, 0–1), egy éles részletből. Immerkær módszere: egy szűrő, ami a sima
 * felületeket és az egyenes éleket is kioltja, így ami marad, az a zaj. A mozgó és részletes helyek miatt a középértékkel számol.
 */
export function measureGrain(rgba: Uint8ClampedArray, width: number, height: number): number {
  const light = Float32Array.from({ length: width * height }, (_, i) => (0.2126 * rgba[4 * i] + 0.7152 * rgba[4 * i + 1] + 0.0722 * rgba[4 * i + 2]) / 255);
  const found: number[] = [];
  const block = 16;
  for (let top = 1; top + block < height; top += block) {
    for (let left = 1; left + block < width; left += block) {
      let sum = 0;
      for (let y = top; y < top + block; y++) {
        for (let x = left; x < left + block; x++) {
          const i = y * width + x;
          sum += Math.abs(light[i - width - 1] + light[i - width + 1] + light[i + width - 1] + light[i + width + 1]
            - 2 * (light[i - width] + light[i - 1] + light[i + 1] + light[i + width]) + 4 * light[i]);
        }
      }
      found.push(sum / (block * block));
    }
  }
  found.sort((a, b) => a - b);
  return ((found[Math.floor(found.length * 0.3)] ?? 0) * Math.sqrt(Math.PI / 2)) / 6;
}

const CLEAN = `#version 300 es
precision highp float;
uniform sampler2D frame, past;
uniform vec2 texel;
uniform float noise, fresh;
in vec2 uv;
out vec4 color;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
// Az előző kimenet a keretbe rajzolva fejjel lefelé áll.
vec3 old(vec2 at) { return texture(past, vec2(at.x, 1.0 - at.y)).rgb; }
void main() {
  vec3 here = texture(frame, uv).rgb;
  // Térben: a hasonló szomszédok átlaga, így az élek élesek maradnak. A színes foltosság ellen szélesebb tűréssel.
  float center = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) center += dot(texture(frame, uv + texel * vec2(x, y)).rgb, LUMA) / 9.0;
  float light = 0.0, lightSum = 0.0;
  vec3 tint = vec3(0.0);
  float tintSum = 0.0;
  for (int y = -2; y <= 2; y++) {
    for (int x = -2; x <= 2; x++) {
      // Két képpont közé nézve a kártya négyet átlagol egy olvasással: a 25 minta így is 7×7 képpontot lát.
      vec3 c = texture(frame, uv + texel * vec2(x, y) * 1.3).rgb;
      float l = dot(c, LUMA);
      float d = (l - center) / (2.0 * noise);
      float near = exp(-float(x * x + y * y) / 9.0);
      float w = near * exp(-d * d);
      light += l * w;
      lightSum += w;
      float v = exp(-d * d * 0.25);
      tint += (c - l) * v;
      tintSum += v;
    }
  }
  vec3 still = light / max(lightSum, 1e-4) + tint / max(tintSum, 1e-4);
  // Időben: ahol a kép nem mozdult, ott az előző kockákkal átlagolunk.
  vec3 gap = vec3(0.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 at = uv + texel * vec2(x, y) * 1.5;
      gap += texture(frame, at).rgb - old(at);
    }
  }
  float moved = length(gap / 9.0) / noise;
  float keep = 1.0 - smoothstep(0.55, 1.5, moved);
  vec3 steady = mix(old(uv), mix(here, still, 0.5), fresh);
  color = vec4(mix(still, steady, keep), 1.0);
}`;

const SHOW = `#version 300 es
precision highp float;
uniform sampler2D frame;
in vec2 uv;
out vec4 color;
void main() { color = vec4(texture(frame, vec2(uv.x, 1.0 - uv.y)).rgb, 1.0); }`;

/** Ennyi az új kocka súlya, ahol a kép áll: kb. nyolc kocka átlaga. */
const FRESH = 0.14;

/** Szemcsés, sötétben készült felvétel tisztítása: az álló részeken időben átlagol, a mozgókon csak térben simít. */
export class GrainCleaner {
  readonly canvas: OffscreenCanvas;
  private readonly program: ReturnType<typeof startProgram>;
  private readonly show: { use: () => void; uniform: (name: string) => WebGLUniformLocation | null };
  private readonly targets: { frame: WebGLFramebuffer; texture: WebGLTexture }[];
  private turn = 0;
  private empty = true;
  private noise = 0;

  constructor(private readonly width: number, private readonly height: number, private readonly strength: GrainStrength) {
    this.program = startProgram(width, height, CLEAN, ['frame', 'past', 'texel', 'noise', 'fresh']);
    const { canvas, gl } = this.program;
    this.canvas = canvas;
    this.show = this.program.also(SHOW, ['frame']);
    // Nyolc biten a sok apró lépés elakadna a kerekítésben.
    const fine = gl.getExtension('EXT_color_buffer_float') !== null;
    this.targets = [0, 1].map(() => {
      gl.activeTexture(gl.TEXTURE1);
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      for (const key of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, key, gl.LINEAR);
      for (const key of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, key, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, fine ? gl.RGBA16F : gl.RGBA8, width, height, 0, gl.RGBA, fine ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
      const frame = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      return { frame, texture };
    });
    gl.activeTexture(gl.TEXTURE0);
  }

  /** A forrás közepéből megméri a zajt, és lassan követi, ha változik a fény. */
  private measure(source: OffscreenCanvas) {
    const [w, h] = [Math.min(480, this.width), Math.min(270, this.height)];
    const crop = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
    crop.drawImage(source, (this.width - w) >> 1, (this.height - h) >> 1, w, h, 0, 0, w, h);
    const now = Math.min(0.12, Math.max(0.004, measureGrain(crop.getImageData(0, 0, w, h).data, w, h)));
    this.noise = this.noise ? this.noise + (now - this.noise) * 0.3 : now;
  }

  private count = 0;
  draw(source: OffscreenCanvas): OffscreenCanvas {
    const { program, targets, show } = this;
    const { gl, uniform } = program;
    if (gl.isContextLost()) throw new Error('A grafikus gyorsítás megszakadt. Próbáld újra.');
    if (this.count++ % 30 === 0) this.measure(source);
    const [past, next] = [targets[this.turn], targets[1 - this.turn]];
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, program.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, past.texture);
    program.use();
    gl.uniform1i(uniform('frame'), 0);
    gl.uniform1i(uniform('past'), 1);
    gl.uniform2f(uniform('texel'), 1 / this.width, 1 / this.height);
    gl.uniform1f(uniform('noise'), this.noise * REACH[this.strength]);
    gl.uniform1f(uniform('fresh'), this.empty ? 1 : FRESH);
    gl.bindFramebuffer(gl.FRAMEBUFFER, next.frame);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, next.texture);
    show.use();
    gl.uniform1i(show.uniform('frame'), 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.turn = 1 - this.turn;
    this.empty = false;
    return this.canvas;
  }

  close() {
    this.program.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
