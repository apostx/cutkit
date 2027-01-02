import type { PlacedCover } from '../model/covers';
import { growth, titleMotion, type Grow, type Still, type TrackSpot } from '../model/titles';
import { coverPlanes, coversAt } from './covers';
import { dropPixels, trackShift, type TitleRaster } from './titles';
import { toI420 } from './yuv';

export const canBurn = (format: string | null) => format === 'I420' || format === 'NV12';

interface Layer {
  from: number;
  to: number;
  still: Still;
  grow?: Grow | undefined;
  track?: TrackSpot[] | undefined;
  /** A helye és a mérete a lejátszott, nem elforgatott képen. */
  box: { x: number; y: number; width: number; height: number };
  opacity: number;
  x: number;
  y: number;
  width: number;
  height: number;
  yuv: Uint8Array;
  alpha: Uint8Array;
  /** Az átlátszóság a színek kétképpontos rácsán. */
  softAlpha: Uint8Array;
}

/** A felvétel elforgatva is tárolhatja a képet: a szöveget is úgy kell elforgatni, `turn` = a lejátszáskori forgatás. */
export function turnRaster(raster: TitleRaster, turn: number, width: number, height: number): TitleRaster {
  if (turn === 0) return raster;
  const { width: w, height: h, x, y, data } = raster;
  const from = new Uint32Array(data.buffer, data.byteOffset, w * h);
  const sideways = turn % 180 !== 0;
  const [tw, th] = sideways ? [h, w] : [w, h];
  const out = new Uint32Array(w * h);
  for (let v = 0; v < h; v++) {
    for (let u = 0; u < w; u++) {
      const at = turn === 90 ? (w - 1 - u) * tw + v : turn === 180 ? (h - 1 - v) * tw + (w - 1 - u) : u * tw + (h - 1 - v);
      out[at] = from[v * w + u];
    }
  }
  const [tx, ty] = turn === 90 ? [y, height - x - w] : turn === 180 ? [width - x - w, height - y - h] : [width - y - h, x];
  return { ...raster, x: tx, y: ty, width: tw, height: th, data: new Uint8ClampedArray(out.buffer) };
}

/**
 * Címek közvetlenül a videó saját színformátumában. A szövegen kívül egyetlen képpont sem változik,
 * így az újrakódolt rész színe nem ugrik meg az eredetihez képest.
 */
export class TitleBurner {
  private readonly layers: Layer[];
  /** Kitakart részletek, minden más alatt. */
  covers: readonly PlacedCover[] = [];

  /** A méret a tárolt képé, forgatás előtt. */
  constructor(rasters: readonly TitleRaster[], private readonly colors: VideoColorSpaceInit, private readonly width: number, private readonly height: number, private readonly turn: number) {
    this.layers = rasters.map((raster) => this.prepare(raster));
  }

  private prepare(raster: TitleRaster): Layer {
    const { from, to, x, y, width: w, height: h, data } = turnRaster(raster, this.turn, this.width, this.height);
    const alpha = new Uint8Array(w * h);
    for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
    const softAlpha = new Uint8Array((w * h) / 4);
    for (let v = 0; v < h; v += 2) {
      for (let u = 0; u < w; u += 2) {
        const at = v * w + u;
        softAlpha[(v * w) / 4 + u / 2] = (alpha[at] + alpha[at + 1] + alpha[at + w] + alpha[at + w + 1] + 2) >> 2;
      }
    }
    return { from, to, still: raster.still, grow: raster.grow, track: raster.track, box: { x: raster.x, y: raster.y, width: raster.width, height: raster.height }, opacity: raster.opacity ?? 1, x, y, width: w, height: h, yuv: toI420(data, w, h, this.colors), alpha, softAlpha };
  }

  /** Rárajzolja az épp látszó címeket, alájuk pedig az `under` képeit. Az eredeti kockát lezárja, ha újat ad helyette. */
  async apply(frame: VideoFrame, time: number, under: readonly TitleRaster[] = []): Promise<VideoFrame> {
    const shown = [...under.map((raster) => this.prepare(raster)), ...this.layers].flatMap((layer) => {
      const motion = titleMotion(layer, time);
      return motion ? [{ layer, motion }] : [];
    });
    const [w, h] = this.turn % 180 === 0 ? [this.width, this.height] : [this.height, this.width];
    const hidden = coversAt(this.covers, time, w, h);
    if (shown.length === 0 && hidden.length === 0) return frame;
    try {
      const data = new Uint8Array(frame.allocationSize());
      const layout = await frame.copyTo(data);
      coverPlanes(data, layout, frame.format!, hidden, { width: this.width, height: this.height, turn: this.turn, fullRange: this.colors.fullRange === true });
      const drop = (amount: number) => dropPixels(amount, this.width, this.height);
      for (const { layer, motion } of shown) this.blend(data, layout, frame.format!, layer, motion.alpha * layer.opacity, drop(motion.drop), growth(layer.grow, time - layer.from), layer.track ? trackShift(layer.track, time, layer.box, w, h) : [0, 0]);
      const { width, height } = frame.visibleRect!;
      return new VideoFrame(data, {
        format: frame.format!, codedWidth: width, codedHeight: height, layout, colorSpace: this.colors,
        timestamp: frame.timestamp, duration: frame.duration ?? undefined,
      });
    } finally {
      frame.close();
    }
  }

  /** `grown`: amíg kinő, a réteg a saját helyén belül tolódik, vagy csak a bal széle látszik. */
  blend(data: Uint8Array, layout: PlaneLayout[], format: string, layer: Layer, opacity: number, drop: number, grown: ReturnType<typeof growth> = null, shift: readonly [number, number] = [0, 0]) {
    const { x, y, width: w, height: h, yuv, alpha, softAlpha } = layer;
    /** A lejátszott kép szerinti eltolás a tárolt, esetleg elforgatott képen. */
    const turned = (sx: number, sy: number) => (this.turn === 90 ? [sy, -sx] : this.turn === 180 ? [-sx, -sy] : this.turn === 270 ? [-sy, sx] : [sx, sy]);
    const [wide, high] = this.turn % 180 === 0 ? [w, h] : [h, w];
    const even = (n: number) => 2 * Math.round(n / 2);
    const [dx, dy] = grown ? turned(even(grown.x * wide), even(grown.y * high)) : turned(shift[0], shift[1] + drop);
    /** Kinövés közben csak a réteg saját területe látszik: [bal, fent, jobb, lent]. */
    const window = [-Infinity, -Infinity, Infinity, Infinity];
    if (grown) {
      const hidden = even(wide * (1 - grown.visible));
      const sides = { 0: [0, 0, hidden, 0], 90: [0, hidden, 0, 0], 180: [hidden, 0, 0, 0], 270: [0, 0, 0, hidden] }[this.turn] ?? [0, 0, hidden, 0];
      window.splice(0, 4, x + sides[0], y + sides[1], x + w - sides[2], y + h - sides[3]);
    }
    const strength = Math.round(opacity * 256);
    /** Egy színsík: `scale` = 1 a fényerőnél, 2 a kétképpontos színeknél. */
    const plane = ({ offset, stride }: PlaneLayout, shift: number, pixel: number, scale: number, ink: Uint8Array, mask: Uint8Array) => {
      const [left, top, across, tall] = [(x + dx) / scale, (y + dy) / scale, w / scale, h / scale];
      const [right, bottom] = [this.width / scale, this.height / scale];
      const [u0, v0, u1, v1] = window.map((n, i) => n / scale - (i % 2 ? top : left));
      for (let v = Math.max(0, -top, v0); v < Math.min(tall, bottom - top, v1); v++) {
        for (let u = Math.max(0, -left, u0); u < Math.min(across, right - left, u1); u++) {
          const a = mask[v * across + u] * strength;
          if (a === 0) continue;
          const at = offset + (top + v) * stride + (left + u) * pixel + shift;
          data[at] += Math.round(((ink[v * across + u] - data[at]) * a) / 65280);
        }
      }
    };
    const size = w * h;
    const [inkU, inkV] = [yuv.subarray(size, size * 1.25), yuv.subarray(size * 1.25)];
    plane(layout[0], 0, 1, 1, yuv, alpha);
    if (format === 'NV12') {
      plane(layout[1], 0, 2, 2, inkU, softAlpha);
      plane(layout[1], 1, 2, 2, inkV, softAlpha);
    } else {
      plane(layout[1], 0, 1, 2, inkU, softAlpha);
      plane(layout[2], 0, 1, 2, inkV, softAlpha);
    }
  }
}
