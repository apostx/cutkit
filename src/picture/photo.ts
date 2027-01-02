import { drawFitted } from './fill';

/** Ha kitöltéskor ennél kevesebb maradna a fotóból, inkább egészben mutatjuk, elmosott háttéren. */
const ENOUGH = 0.7;

/** Egy fotó a videó alakjában. */
export function paintPhoto(photo: CanvasImageSource & { width: number; height: number }, width: number, height: number): OffscreenCanvas {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { alpha: false })!;
  context.imageSmoothingQuality = 'high';
  const ratio = photo.width / photo.height / (width / height);
  if (Math.min(ratio, 1 / ratio) < ENOUGH) {
    drawFitted(context, photo, photo.width, photo.height, width, height);
  } else {
    const scale = Math.max(width / photo.width, height / photo.height);
    const [w, h] = [photo.width * scale, photo.height * scale];
    context.drawImage(photo, (width - w) / 2, (height - h) / 2, w, h);
  }
  return canvas;
}

/** Egyszínű lap, a szélei felé egy árnyalattal sötétebb, hogy ne legyen lapos. */
export function paintCard(color: string, width: number, height: number): OffscreenCanvas {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { alpha: false })!;
  context.fillStyle = color;
  context.fillRect(0, 0, width, height);
  const shade = context.createRadialGradient(width / 2, height * 0.45, Math.min(width, height) * 0.2, width / 2, height / 2, Math.hypot(width, height) * 0.55);
  shade.addColorStop(0, 'rgb(255 255 255 / 0.06)');
  shade.addColorStop(1, 'rgb(0 0 0 / 0.16)');
  context.fillStyle = shade;
  context.fillRect(0, 0, width, height);
  return canvas;
}

/** Ezen a színen melyik betű olvasható jobban: a sötét vagy a fehér. */
export function inkOn(color: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#101820' : '#ffffff';
}
