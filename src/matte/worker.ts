import { CanvasSink } from 'mediabunny';
import { openMedia } from '../media/open';
import { Matter } from './model';
import { packMatte, type PackedMatte } from './pack';
import { matteSize } from './size';
import { steadyAlpha } from './steady';

export type MatteRequest =
  | { type: 'frame'; picture: ImageBitmap }
  | { type: 'range'; file: File; from: number; to: number };

export type MatteMessage =
  | { type: 'frame'; alpha: Uint8Array; width: number; height: number }
  | { type: 'step'; seconds: number }
  | { type: 'range'; mattes: PackedMatte[] }
  | { type: 'error'; message: string };

const send = (message: MatteMessage) => self.postMessage(message);
const loaded = new Map<boolean, Promise<Matter>>();
const load = (wide: boolean) => {
  let matter = loaded.get(wide);
  if (!matter) loaded.set(wide, matter = Matter.load(wide));
  return matter;
};

/** Ennyivel előbb kezd, hogy a simítás a darab első kockájára már beálljon. */
const WARM = 0.15;

async function range({ file, from, to }: Extract<MatteRequest, { type: 'range' }>): Promise<PackedMatte[]> {
  const { input, video } = await openMedia(file);
  try {
    const size = matteSize(await video.getDisplayWidth(), await video.getDisplayHeight());
    const matter = await load(size.width > size.height);
    const out: PackedMatte[] = [];
    let before: { alpha: Uint8Array; rgba: Uint8ClampedArray } | null = null;
    for await (const { canvas, timestamp, duration } of new CanvasSink(video, { ...size, fit: 'fill', poolSize: 1 }).canvases(Math.max(0, from - WARM), to)) {
      const context = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D;
      const rgba = context.getImageData(0, 0, size.width, size.height).data;
      const alpha = steadyAlpha(await matter.find(rgba), before?.alpha ?? null, rgba, before?.rgba ?? null);
      before = { alpha, rgba };
      if (timestamp < from - 1e-3) continue;
      out.push({ time: timestamp, data: await packMatte(alpha) });
      send({ type: 'step', seconds: duration });
    }
    return out;
  } finally {
    input.dispose();
  }
}

self.onmessage = async ({ data }: MessageEvent<MatteRequest>) => {
  try {
    if (data.type === 'range') return send({ type: 'range', mattes: await range(data) });
    const { picture } = data;
    const size = matteSize(picture.width, picture.height);
    const context = new OffscreenCanvas(size.width, size.height).getContext('2d', { alpha: false })!;
    context.imageSmoothingQuality = 'high';
    context.drawImage(picture, 0, 0, size.width, size.height);
    const alpha = await (await load(size.width > size.height)).find(context.getImageData(0, 0, size.width, size.height).data);
    send({ type: 'frame', alpha, ...size });
  } catch (error) {
    send({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};
