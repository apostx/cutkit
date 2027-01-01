import { startProgram } from './renderer';

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D a, b, there, back;
uniform vec2 size;
uniform float t, unit;
in vec2 uv;
out vec4 color;
vec2 flow(sampler2D map, vec2 at) { return texture(map, at).rg / size; }
// Mennyire nem zár az oda-vissza út; ahol nagy, ott az egyik kockán takarásban van, amit keresünk.
float gap(sampler2D go, sampler2D home, vec2 at) {
  vec2 f = flow(go, at);
  return length((f + flow(home, at + f)) * size) * unit;
}
void main() {
  vec2 ab = flow(there, uv), ba = flow(back, uv);
  // A köztes pillanatból mindkét kockára visszamutató út (Super SloMo közelítése).
  vec2 atA = uv - (1.0 - t) * t * ab + t * t * ba;
  vec2 atB = uv + (1.0 - t) * (1.0 - t) * ab - t * (1.0 - t) * ba;
  float wa = (1.0 - t) * exp(-gap(there, back, atA));
  float wb = t * exp(-gap(back, there, atB));
  color = vec4(mix(texture(b, atB).rgb, texture(a, atA).rgb, wa / (wa + wb + 1e-9)), 1.0);
}`;

/** Két kocka közé rajzol egy harmadikat, a köztük mért mozgás szerint. */
export class Morpher {
  private readonly program: ReturnType<typeof startProgram>;
  private readonly maps: WebGLTexture[];

  constructor(width: number, height: number, private readonly flowWidth: number, private readonly flowHeight: number) {
    this.program = startProgram(width, height, FRAGMENT, ['a', 'b', 'there', 'back', 'size', 't', 'unit']);
    const { gl, uniform } = this.program;
    ['a', 'b', 'there', 'back'].forEach((name, unit) => gl.uniform1i(uniform(name), unit));
    gl.uniform2f(uniform('size'), flowWidth, flowHeight);
    // Az eltérést mindig ugyanakkora képen mérjük, akármekkora a mozgástérkép.
    gl.uniform1f(uniform('unit'), 768 / Math.max(flowWidth, flowHeight));
    this.maps = [gl.TEXTURE2, gl.TEXTURE3].map((unit) => {
      gl.activeTexture(unit);
      const map = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, map);
      for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
      return map;
    });
  }

  /** Új képpár: az első és a második kocka, és a mozgás oda és vissza. */
  load(a: OffscreenCanvas, b: OffscreenCanvas, there: Float32Array, back: Float32Array) {
    const { gl } = this.program;
    if (gl.isContextLost()) throw new Error('A grafikus gyorsítás megszakadt. Próbáld újra.');
    [a, b].forEach((image, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    });
    [there, back].forEach((map, i) => {
      gl.activeTexture(gl.TEXTURE2 + i);
      gl.bindTexture(gl.TEXTURE_2D, this.maps[i]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, this.flowWidth, this.flowHeight, 0, gl.RG, gl.FLOAT, map);
    });
  }

  /** A kocka `t` helyen, 0 és 1 között. A következő hívás felülírja. */
  draw(t: number): OffscreenCanvas {
    const { gl, uniform, canvas } = this.program;
    gl.uniform1f(uniform('t'), t);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return canvas;
  }

  close() {
    this.program.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
