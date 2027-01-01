import type { Source } from '../model/types';
import { grabber, reader } from '../media/lazy';
import { suggest } from './correction';
import { PictureRenderer } from './renderer';

export interface ThumbnailStyle {
  text: string;
  position: 'top' | 'bottom';
  /** Fényerő, kontraszt és színek javítása ezen az egy képen. */
  vivid: boolean;
}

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

/** A lehető legnagyobb betű, amivel a szöveg legfeljebb három sorban elfér. */
export function fitText(
  text: string, width: number, height: number, measure: (line: string, size: number) => number,
): { size: number; lines: string[] } {
  const words = text.trim().split(/\s+/);
  const wrap = (size: number) => {
    const lines: string[] = [];
    for (const word of words) {
      const longer = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
      if (lines.length && measure(longer, size) <= width) lines[lines.length - 1] = longer;
      else lines.push(word);
    }
    return lines;
  };
  const smallest = height * 0.05;
  let size = height * 0.2;
  for (;; size *= 0.94) {
    const lines = wrap(size);
    if (size <= smallest || (lines.length <= 3 && lines.every((line) => measure(line, size) <= width))) return { size, lines };
  }
}

export async function composeThumbnail(frame: OffscreenCanvas, { text, position, vivid }: ThumbnailStyle): Promise<OffscreenCanvas> {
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

  if (text.trim()) {
    const font = (size: number) => `800 ${size}px ${FONT}`;
    await document.fonts.load(font(40), text);
    const margin = width * 0.05;
    const measure = (line: string, size: number) => {
      context.font = font(size);
      return context.measureText(line).width;
    };
    const { size, lines } = fitText(text, width - 2 * margin, height, measure);
    context.font = font(size);
    context.textBaseline = 'alphabetic';
    context.lineJoin = 'round';
    context.lineWidth = size * 0.22;
    context.strokeStyle = '#0d151b';
    context.fillStyle = '#fff';
    const step = size * 1.04;
    const first = position === 'top' ? margin + size * 0.82 : height - margin - size * 0.12 - step * (lines.length - 1);
    // Előbb minden körvonal, hogy a következő sor ne takarjon bele az előzőbe.
    lines.forEach((line, i) => context.strokeText(line, margin, first + i * step));
    lines.forEach((line, i) => context.fillText(line, margin, first + i * step));
  }
  return canvas;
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
