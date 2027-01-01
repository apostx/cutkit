import { fitText } from './fit';

/** Záróképernyő: kész háttér, amire a YouTube-on rákerülnek az ajánlott videók és a feliratkozás gomb. */
export interface EndScreen {
  layout: 'one' | 'two';
  text: string;
  /** Egy szín, vagy az utolsó kocka elmosva, vagy saját kép. */
  back: { kind: 'color'; color: string } | { kind: 'last' } | { kind: 'photo'; picture: ImageBitmap };
}

/** A YouTube az utolsó 5–20 másodpercet engedi. */
export const END_LENGTHS = [10, 15, 20] as const;
/** Ennél rövidebb videóhoz a YouTube nem ad záróképernyőt. */
export const SHORTEST_VIDEO = 25;

export interface Spot { x: number; y: number; width: number; height: number; round?: boolean; label: string }

/** A helyek a kép arányában; a videók 16:9-esek, a feliratkozás kerek. */
export function endSpots(layout: EndScreen['layout'], ratio: number): Spot[] {
  const video = (x: number, y: number, width: number, label: string): Spot => ({ x, y, width, height: (width * ratio * 9) / 16, label });
  const circle = (x: number, y: number, width: number): Spot => ({ x, y, width, height: width * ratio, round: true, label: 'Feliratkozás' });
  return layout === 'one'
    ? [video(0.08, 0.37, 0.5, 'Következő videó'), circle(0.7, 0.45, 0.18)]
    : [video(0.07, 0.35, 0.38, 'Következő videó'), video(0.55, 0.35, 0.38, 'Ezt is ajánlom'), circle(0.445, 0.765, 0.11)];
}

const FONT = "'Bricolage Grotesque Variable', 'Figtree Variable', sans-serif";

const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 150;
};

export async function paintEndScreen({ layout, text, back }: EndScreen, last: CanvasImageSource & { width: number; height: number }, width: number, height: number): Promise<OffscreenCanvas> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { alpha: false })!;
  context.imageSmoothingQuality = 'high';
  if (back.kind === 'color') {
    context.fillStyle = back.color;
    context.fillRect(0, 0, width, height);
  } else {
    const picture = back.kind === 'photo' ? back.picture : last;
    const draw = (source: CanvasImageSource & { width: number; height: number }) => {
      const scale = Math.max(width / source.width, height / source.height);
      const [w, h] = [source.width * scale, source.height * scale];
      context.drawImage(source, (width - w) / 2, (height - h) / 2, w, h);
    };
    if (back.kind === 'last') {
      // Kicsinyítés és nagyítás: minden böngészőben működő, gyors elmosás.
      let small = new OffscreenCanvas(Math.max(2, Math.round(picture.width / 4)), Math.max(2, Math.round(picture.height / 4)));
      small.getContext('2d')!.drawImage(picture, 0, 0, small.width, small.height);
      while (small.width > 24) {
        const next = new OffscreenCanvas(Math.round(small.width / 2), Math.max(2, Math.round(small.height / 2)));
        next.getContext('2d')!.drawImage(small, 0, 0, next.width, next.height);
        small = next;
      }
      draw(small);
    } else {
      draw(picture);
    }
    context.fillStyle = 'rgb(13 21 27 / 0.45)';
    context.fillRect(0, 0, width, height);
  }
  const ink = back.kind === 'color' && light(back.color) ? '#0d151b' : '#ffffff';
  const unit = Math.min(width, height) / 100;
  await document.fonts.load(`800 40px ${FONT}`, text || 'a');

  if (text.trim()) {
    const font = (size: number) => `800 ${size}px ${FONT}`;
    const measure = (line: string, size: number) => {
      context.font = font(size);
      return context.measureText(line).width;
    };
    const { size, lines } = fitText(text, width * 0.9, height * 0.5, measure);
    context.font = font(size);
    context.fillStyle = ink;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    lines.slice(0, 2).forEach((line, i, all) => context.fillText(line, width / 2, height * 0.14 + (i - (all.length - 1) / 2) * size * 1.08));
  }
  for (const spot of endSpots(layout, width / height)) {
    const box = [spot.x * width, spot.y * height, spot.width * width, spot.height * height] as const;
    context.beginPath();
    if (spot.round) context.ellipse(box[0] + box[2] / 2, box[1] + box[3] / 2, box[2] / 2, box[3] / 2, 0, 0, Math.PI * 2);
    else context.roundRect(...box, unit * 2);
    context.globalAlpha = 0.14;
    context.fillStyle = ink;
    context.fill();
    context.globalAlpha = 0.9;
    context.lineWidth = unit * 0.6;
    context.strokeStyle = ink;
    context.stroke();
    context.globalAlpha = 1;
    context.font = `600 ${unit * 4}px 'Figtree Variable', sans-serif`;
    context.fillStyle = ink;
    context.textBaseline = 'middle';
    // A felirat a hely mellé kerül: a közepét a YouTube úgyis eltakarja.
    const beside = spot.round && layout === 'two';
    context.textAlign = beside ? 'left' : 'center';
    context.fillText(spot.label, beside ? box[0] + box[2] + unit * 3 : box[0] + box[2] / 2, beside ? box[1] + box[3] / 2 : box[1] - unit * 3.6);
  }
  return canvas;
}
