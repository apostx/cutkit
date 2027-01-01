import { startProgram } from './renderer';

/** Mi kerüljön az ember mögé: a saját háttere elmosva, más kép vagy szín, vagy kockánként más (a `draw` kapja meg). */
export type MatteBack = { kind: 'blur'; strength: 1 | 2 | 3 } | { kind: 'image'; image: ImageBitmap } | { kind: 'live' } | { kind: 'light'; strength: 1 | 2 | 3 };

const COPY = `#version 300 es
precision highp float;
uniform sampler2D frame, mask;
uniform vec2 texel;
uniform float stage;
in vec2 uv;
out vec4 color;
void main() {
  if (stage < 0.5) {
    // Az embert kihagyjuk, különben az elmosott háttérben fényudvar lenne körülötte.
    float back = 1.0 - smoothstep(0.02, 0.5, texture(mask, uv).r);
    color = vec4(texture(frame, uv).rgb * back, back);
    return;
  }
  // Gauss-elmosás egy irányban; a keretbe rajzolt kép fejjel lefelé áll, ezért itt fordítva olvassuk.
  vec2 at = vec2(uv.x, 1.0 - uv.y);
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int i = -6; i <= 6; i++) {
    float weight = exp(-float(i * i) / 18.0);
    sum += texture(frame, at + texel * float(i)) * weight;
    total += weight;
  }
  color = sum / total;
}`;

const MIX = `#version 300 es
precision highp float;
uniform sampler2D frame, mask, back;
uniform float blurred, light;
in vec2 uv;
out vec4 color;
void main() {
  float person = smoothstep(0.12, 0.88, texture(mask, uv).r);
  if (light > 0.0) {
    // Mintha lámpa világítana rá: az ember világosabb, a háttér tőle távolodva, lágyan sötétedik. Közvetlenül mellette
    // is sötétebb már valamennyire, különben fénykeret látszana körülötte.
    vec3 c = texture(frame, uv).rgb;
    float away = texture(back, vec2(uv.x, 1.0 - uv.y)).a;
    vec3 lit = pow(c, vec3(1.0 - 0.045 * light)) * (1.0 + 0.055 * light);
    vec3 dim = c * (1.0 - 0.13 * light);
    dim = mix(vec3(dot(dim, vec3(0.2126, 0.7152, 0.0722))), dim, 1.0 - 0.1 * light);
    color = vec4(clamp(mix(mix(c, dim, 0.62 + 0.38 * smoothstep(0.3, 1.0, away)), lit, person), 0.0, 1.0), 1.0);
    return;
  }
  vec4 behind = blurred > 0.5 ? texture(back, vec2(uv.x, 1.0 - uv.y)) : vec4(texture(back, uv).rgb, 1.0);
  // Ahol a háttér sehol sem látszott (az ember közepén), ott nincs is rá szükség.
  vec3 b = behind.a > 0.003 ? behind.rgb / behind.a : texture(frame, uv).rgb;
  color = vec4(mix(b, texture(frame, uv).rgb, person), 1.0);
}`;

/** Az elmosást ekkora képen számoljuk: elmosva úgysem látszik, és így 4K-nál is gyors. */
const SOFT = 320;

/** Az embert a helyén hagyja, mögé elmosott vagy másik hátteret tesz. */
export class MattePainter {
  readonly canvas: OffscreenCanvas;
  private readonly gl: WebGL2RenderingContext;
  private readonly mix: ReturnType<typeof startProgram>;
  private readonly soft: ReturnType<typeof startProgram>['use'];
  private readonly copy: { use: () => void; uniform: (name: string) => WebGLUniformLocation | null };
  private readonly targets: { frame: WebGLFramebuffer; texture: WebGLTexture }[] = [];
  private readonly size: { width: number; height: number };
  private readonly maskTexture: WebGLTexture;
  private readonly imageTexture: WebGLTexture;

  constructor(private readonly width: number, private readonly height: number, private readonly back: MatteBack) {
    this.mix = startProgram(width, height, MIX, ['frame', 'mask', 'back', 'blurred', 'light']);
    const { canvas, gl } = this.mix;
    this.canvas = canvas;
    this.gl = gl;
    this.copy = this.mix.also(COPY, ['frame', 'mask', 'texel', 'stage']);
    this.soft = this.mix.use;
    const scale = SOFT / Math.max(width, height);
    this.size = { width: Math.max(2, Math.round(width * scale)), height: Math.max(2, Math.round(height * scale)) };
    const texture = (unit: number) => {
      gl.activeTexture(unit);
      const made = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, made);
      for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
      return made;
    };
    for (let i = 0; i < 2; i++) {
      const made = texture(gl.TEXTURE2);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.size.width, this.size.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const frame = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, made, 0);
      this.targets.push({ frame, texture: made });
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.maskTexture = texture(gl.TEXTURE1);
    this.imageTexture = texture(gl.TEXTURE2);
    if (back.kind === 'image') gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, back.image);
    gl.activeTexture(gl.TEXTURE0);
  }

  draw(source: OffscreenCanvas | HTMLCanvasElement, alpha: Uint8Array, maskWidth: number, maskHeight: number, behind?: OffscreenCanvas): OffscreenCanvas {
    const { gl, back, mix, copy, size, targets } = this;
    if (gl.isContextLost()) throw new Error('A grafikus gyorsítás megszakadt. Próbáld újra.');
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.maskTexture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, maskWidth, maskHeight, 0, gl.RED, gl.UNSIGNED_BYTE, alpha);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, mix.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);

    const soft = back.kind === 'blur' || back.kind === 'light';
    if (soft) {
      copy.use();
      gl.uniform1i(copy.uniform('frame'), 0);
      gl.uniform1i(copy.uniform('mask'), 1);
      gl.viewport(0, 0, size.width, size.height);
      const pass = (from: WebGLTexture, to: number, stage: number, x: number, y: number) => {
        gl.bindTexture(gl.TEXTURE_2D, from);
        gl.bindFramebuffer(gl.FRAMEBUFFER, targets[to].frame);
        gl.uniform1f(copy.uniform('stage'), stage);
        gl.uniform2f(copy.uniform('texel'), x / size.width, y / size.height);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      pass(mix.texture, 0, 0, 0, 0);
      // Egyre szélesebb lépésekkel: kevés mintával is sima.
      for (const step of back.kind === 'light' ? [1, 2.5, 5, 9, 14] : [0.6, 1.2, 2.2].slice(0, back.strength)) {
        pass(targets[0].texture, 1, 1, step, 0);
        pass(targets[1].texture, 0, 1, 0, step);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, mix.texture);
      gl.viewport(0, 0, this.width, this.height);
    }
    this.soft();
    gl.uniform1i(mix.uniform('frame'), 0);
    gl.uniform1i(mix.uniform('mask'), 1);
    gl.uniform1i(mix.uniform('back'), 2);
    gl.uniform1f(mix.uniform('blurred'), back.kind === 'blur' ? 1 : 0);
    gl.uniform1f(mix.uniform('light'), back.kind === 'light' ? back.strength : 0);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, soft ? targets[0].texture : this.imageTexture);
    if (behind) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, behind);
    gl.activeTexture(gl.TEXTURE0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return this.canvas;
  }

  close() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
