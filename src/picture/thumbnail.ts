import type { Source } from '../model/types';
import { grabber, reader } from '../media/lazy';
import type { ThumbDesign } from '../model/thumbs';
import { matteFrame } from '../matte/client';
import { suggest } from './correction';
import { cutPerson, hasPerson, type Mask } from './cutout';
import { fitText } from './fit';
import { paintTitle } from './titles';
import { PictureRenderer } from './renderer';

/** A YouTube ezt a szélességet ajánlja; telefonról 2 MB a feltöltés határa. */
const MAX_WIDTH = 3840;
const MAX_BYTES = 2_000_000;
const FONT = "'Bricolage Grotesque Variable', 'Figtree Variable', sans-serif";

export async function thumbnailFrame(source: Source, time: number, width = MAX_WIDTH): Promise<OffscreenCanvas> {
  const [{ openMedia }, { grabFrame }] = await Promise.all([reader(), grabber()]);
  const media = await openMedia(source.file);
  try {
    return await grabFrame(media.video, time, width);
  } finally {
    media.input.dispose();
  }
}

/** Egy felirat helye a képen, képpontban. */
export interface TextBox {
  id: string;
  left: number;
  top: number;
  width: number;
  height: number;
  /** Ennyit mozdulhat el a képen belül. */
  free: { x: number; y: number };
}

const masks = new WeakMap<OffscreenCanvas, Promise<Mask>>();
/** Az ember maszkja egy kockán; ugyanahhoz a kockához csak egyszer kell megkeresni. Nagy képnél is elég egy közepes méretűn. */
export function maskOf(frame: OffscreenCanvas): Promise<Mask> {
  let mask = masks.get(frame);
  if (!mask) {
    const small = new OffscreenCanvas(960, Math.max(2, Math.round((960 * frame.height) / frame.width)));
    const context = small.getContext('2d')!;
    context.imageSmoothingQuality = 'high';
    context.drawImage(frame, 0, 0, small.width, small.height);
    mask = matteFrame(small);
    mask.catch(() => masks.delete(frame));
    masks.set(frame, mask);
  }
  return mask;
}

/** A kész bélyegkép, és hogy hol vannak rajta a feliratok (a húzáshoz). */
export async function composeThumbnail(frame: OffscreenCanvas, { texts, vivid, sign, person }: Pick<ThumbDesign, 'texts' | 'vivid' | 'sign' | 'person'>): Promise<{ picture: OffscreenCanvas; boxes: TextBox[] }> {
  const { width, height } = frame;
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d')!;
  context.drawImage(frame, 0, 0);

  if (vivid && PictureRenderer.supported()) {
    const small = new OffscreenCanvas(160, Math.max(1, Math.round((160 * height) / width)));
    const look = small.getContext('2d')!;
    look.drawImage(frame, 0, 0, small.width, small.height);
    const correction = suggest(look.getImageData(0, 0, small.width, small.height).data, small.width, small.height);
    if (correction) {
      const renderer = new PictureRenderer(width, height);
      // A bélyegkép kicsiben, sok másik között jelenik meg: itt bátrabb színek kellenek, mint a videóban.
      context.drawImage(renderer.draw(frame, { ...correction, saturation: correction.saturation + 0.15 }), 0, 0);
      renderer.close();
    }
  }
  if (person) {
    const mask = await maskOf(frame);
    if (hasPerson(mask)) context.drawImage(cutPerson(canvas, mask, person), 0, 0);
  }
  if (sign) {
    const { canvas: image, x, y } = paintTitle({ style: 'sign', text: '', sub: '', color: sign.color, sign }, width, height);
    context.drawImage(image, x, y);
  }

  const written = texts.filter(({ text }) => text.trim());
  const font = (size: number) => `800 ${size}px ${FONT}`;
  await document.fonts.load(font(40), written.map(({ text }) => text).join('') || 'a');
  const margin = width * 0.05;
  const measure = (line: string, size: number) => {
    context.font = font(size);
    return context.measureText(line).width;
  };
  const boxes = written.map(({ id, text, x, y, size: wanted, color }): TextBox => {
    const { size, lines } = fitText(text, width - 2 * margin, height * (wanted === 'big' ? 1 : 0.5), measure);
    context.font = font(size);
    context.textBaseline = 'alphabetic';
    context.lineJoin = 'round';
    context.lineWidth = size * 0.22;
    context.strokeStyle = '#0d151b';
    context.fillStyle = color;
    const step = size * 1.04;
    const [blockWidth, blockHeight] = [Math.max(...lines.map((line) => context.measureText(line).width)), size * 0.94 + step * (lines.length - 1)];
    const free = { x: Math.max(0, width - 2 * margin - blockWidth), y: Math.max(0, height - 2 * margin - blockHeight) };
    const [left, top] = [margin + x * free.x, margin + y * free.y];
    // Középen középre, jobb oldalon jobbra zár.
    const at = (line: string, i: number) => [left + (blockWidth - context.measureText(line).width) * x, top + size * 0.82 + i * step] as const;
    // Előbb minden körvonal, hogy a következő sor ne takarjon bele az előzőbe.
    lines.forEach((line, i) => context.strokeText(line, ...at(line, i)));
    lines.forEach((line, i) => context.fillText(line, ...at(line, i)));
    return { id, left, top, width: blockWidth, height: blockHeight, free };
  });
  return { picture: canvas, boxes };
}

/** JPEG, ami telefonról is feltölthető: előbb a minőségből, aztán a méretből enged. */
export async function encodeThumbnail(canvas: OffscreenCanvas): Promise<Blob> {
  let picture = canvas;
  for (;;) {
    for (const quality of [0.93, 0.88, 0.82, 0.75]) {
      const blob = await picture.convertToBlob({ type: 'image/jpeg', quality });
      if (blob.size <= MAX_BYTES || picture.width <= 1280) return blob;
    }
    const smaller = new OffscreenCanvas(Math.round(picture.width * 0.75), Math.round(picture.height * 0.75));
    smaller.getContext('2d')!.drawImage(picture, 0, 0, smaller.width, smaller.height);
    picture = smaller;
  }
}
