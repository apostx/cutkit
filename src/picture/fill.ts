type Context = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

/** A kép helye egy másik alakú keretben, torzítás és vágás nélkül. */
export function containBox(ratio: number, width: number, height: number): { x: number; y: number; width: number; height: number } {
  const [w, h] = ratio > width / height ? [width, width / ratio] : [height * ratio, height];
  return { x: (width - w) / 2, y: (height - h) / 2, width: w, height: h };
}

/** Másik alakú-e a kép, mint a keret: lennének-e sávok mellette. */
export const hasBars = (ratio: number, width: number, height: number) => Math.abs(ratio / (width / height) - 1) > 0.01;

let small: OffscreenCanvasRenderingContext2D | null = null;
let tiny: OffscreenCanvasRenderingContext2D | null = null;

/**
 * A kép elmosva és kicsit sötétítve kitölti a keretet. Kicsinyítéssel és visszanagyítással mos el, mert az minden
 * böngészőben megy és gyors; a `box` a forrásnak az a része, ahol a kép van.
 */
export function drawBackdrop(context: Context, source: CanvasImageSource, box: { x: number; y: number; width: number; height: number }, width: number, height: number) {
  small ??= new OffscreenCanvas(64, 36).getContext('2d', { alpha: false })!;
  tiny ??= new OffscreenCanvas(16, 9).getContext('2d', { alpha: false })!;
  const [sw, sh] = width >= height ? [64, Math.max(8, Math.round((64 * height) / width))] : [Math.max(8, Math.round((64 * width) / height)), 64];
  const [tw, th] = [Math.max(4, sw >> 2), Math.max(4, sh >> 2)];
  if (small.canvas.width !== sw || small.canvas.height !== sh) Object.assign(small.canvas, { width: sw, height: sh });
  if (tiny.canvas.width !== tw || tiny.canvas.height !== th) Object.assign(tiny.canvas, { width: tw, height: th });
  // A forrásnak az a része, ami kitölti a keretet.
  const scale = Math.max(width / box.width, height / box.height);
  const [cw, ch] = [width / scale, height / scale];
  for (const c of [small, tiny, context]) c.imageSmoothingQuality = 'high';
  small.drawImage(source, box.x + (box.width - cw) / 2, box.y + (box.height - ch) / 2, cw, ch, 0, 0, sw, sh);
  tiny.drawImage(small.canvas, 0, 0, tw, th);
  small.drawImage(tiny.canvas, 0, 0, sw, sh);
  context.drawImage(small.canvas, 0, 0, width, height);
  context.fillStyle = 'rgb(13 21 27 / 0.25)';
  context.fillRect(0, 0, width, height);
}

/** A teljes kép a keretben, mellette a saját elmosott mása. `ratio` a kép alakja, ha a forrás szélén már sávok vannak. */
export function drawFitted(context: Context, source: CanvasImageSource, sourceWidth: number, sourceHeight: number, width: number, height: number, ratio = sourceWidth / sourceHeight) {
  const inner = containBox(ratio, sourceWidth, sourceHeight);
  const box = containBox(ratio, width, height);
  drawBackdrop(context, source, inner, width, height);
  context.drawImage(source, inner.x, inner.y, inner.width, inner.height, box.x, box.y, box.width, box.height);
}
