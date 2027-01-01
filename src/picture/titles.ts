import { isSpeech, spokenWords, titleMotion, type PlacedTitle, type Sign, type TitleLook, type TitleStyle } from '../model/titles';
import { fitText } from './thumbnail';

const DISPLAY = "'Bricolage Grotesque Variable', 'Figtree Variable', sans-serif";
const TEXT = "'Figtree Variable', sans-serif";
const INK = '#0d151b';

/** Kész szövegkép; a helye és a mérete páros, mert a videó színei kétképpontos rácson vannak. */
export interface TitleRaster {
  from: number;
  to: number;
  /** Nem úszik be, hanem egyszerre jelenik meg. */
  still: boolean;
  /** Az egész réteg átlátszósága, 0–1. */
  opacity?: number;
  x: number;
  y: number;
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}

export interface TitleImage {
  canvas: OffscreenCanvas;
  x: number;
  y: number;
}

const down = (n: number) => Math.floor(n / 2) * 2;
const up = (n: number) => Math.ceil(n / 2) * 2;

export const loadTitleFonts = (looks: readonly TitleLook[]) => Promise.all(looks.flatMap(({ text, sub }) => [
  document.fonts.load(`800 40px ${DISPLAY}`, text), document.fonts.load(`600 40px ${TEXT}`, sub || ' '),
]));

/** Akkora vászon, amin a megadott téglalap elfér; a rajzolás a kép koordinátáiban megy. */
function sheet(left: number, top: number, right: number, bottom: number, width: number, height: number) {
  const [x, y] = [Math.max(0, down(left)), Math.max(0, down(top))];
  const canvas = new OffscreenCanvas(Math.max(2, Math.min(down(width), up(right)) - x), Math.max(2, Math.min(down(height), up(bottom)) - y));
  const context = canvas.getContext('2d')!;
  context.translate(-x, -y);
  return { image: { canvas, x, y }, context };
}

const ruler = () => new OffscreenCanvas(1, 1).getContext('2d')!;

/** A felirat sorai és helye. */
function captionLayout(style: TitleStyle, text: string, width: number, height: number) {
  const small = style === 'subtitle';
  const portrait = height > width;
  const context = ruler();
  const measure = (line: string, size: number) => {
    context.font = `800 ${size}px ${DISPLAY}`;
    return context.measureText(line).width;
  };
  // Mindig egyforma betű, hogy sorról sorra ne ugráljon; csak a nagyon hosszú szó miatt kisebb.
  const normal = Math.min(width, height) * (small ? 0.05 : 0.078);
  const size = normal * Math.min(1, (width * 0.84) / Math.max(...text.trim().split(/\s+/).map((word) => measure(word, normal))));
  const { lines } = fitText(text, width * (small && !portrait ? 0.7 : 0.84), size * 5, (line) => measure(line, size));
  const step = size * 1.12;
  // Az alja áll egy helyben: álló videónál a névtábla fölött, fekvőnél lent.
  const bottom = height * (portrait ? (small ? 0.74 : 0.645) : small ? 0.94 : 0.9);
  return { lines, size, step, top: bottom - step * lines.length, bottom, measure: (line: string) => measure(line, size) };
}

/** Színes betű sötét körvonallal. */
function inkPen(context: OffscreenCanvasRenderingContext2D, size: number, color: string) {
  context.font = `800 ${size}px ${DISPLAY}`;
  context.lineJoin = 'round';
  context.lineWidth = size * 0.24;
  context.strokeStyle = INK;
  context.fillStyle = color;
}

/** A felirat egyetlen szava más színnel, pontosan a sorban elfoglalt helyén. */
function paintSpokenWord(style: TitleStyle, text: string, index: number, color: string, width: number, height: number): TitleImage | null {
  const { lines, size, step, top, measure } = captionLayout(style, text, width, height);
  let before = 0;
  for (const [row, line] of lines.entries()) {
    const words = line.split(' ');
    const word = words[index - before];
    if (index - before < words.length) {
      const left = width / 2 - measure(line) / 2 + (measure(words.slice(0, index - before + 1).join(' ')) - measure(word));
      const base = top + row * step + size * 0.84;
      const edge = size * 0.1;
      const { image, context } = sheet(left - edge, base - size * 0.95, left + measure(word) + edge, base + size * 0.3, width, height);
      inkPen(context, size, color);
      context.strokeText(word, left, base);
      context.fillText(word, left, base);
      return image;
    }
    before += words.length;
  }
  return null;
}

/** Ami egy címhez tartozik: maga a szöveg, és feliratnál sorban az épp kimondott szavak. */
export function paintPlaced(placed: PlacedTitle, width: number, height: number): { from: number; to: number; still: boolean; image: TitleImage }[] {
  const { from, to, title, spokenColor } = placed;
  const still = isSpeech(title.style) || title.style === 'sign';
  const words = still && spokenColor ? spokenWords(placed).flatMap((word) => {
    const image = paintSpokenWord(title.style, title.text, word.index, spokenColor, width, height);
    return image ? [{ from: word.from, to: word.to, still, image }] : [];
  }) : [];
  return [{ from, to, still, image: paintTitle(title, width, height) }, ...words];
}

/** Nyíl, karika vagy keret, sötét körvonallal, hogy világos képen is látsszon. */
function paintSign({ shape, x1, y1, x2, y2 }: Sign, color: string, width: number, height: number): TitleImage {
  const line = Math.max(3, Math.min(width, height) * 0.014);
  const [ax, ay, bx, by] = [x1 * width, y1 * height, x2 * width, y2 * height];
  const head = line * 4.5;
  const edge = head + line * 2;
  const { image, context } = sheet(Math.min(ax, bx) - edge, Math.min(ay, by) - edge, Math.max(ax, bx) + edge, Math.max(ay, by) + edge, width, height);
  const path = new Path2D();
  if (shape === 'circle') {
    path.ellipse((ax + bx) / 2, (ay + by) / 2, Math.max(line, Math.abs(bx - ax) / 2), Math.max(line, Math.abs(by - ay) / 2), 0, 0, Math.PI * 2);
  } else if (shape === 'box') {
    path.roundRect(Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay), line * 1.5);
  } else {
    const angle = Math.atan2(by - ay, bx - ax);
    path.moveTo(ax, ay);
    path.lineTo(bx, by);
    for (const side of [-1, 1]) {
      path.moveTo(bx, by);
      path.lineTo(bx - head * Math.cos(angle + side * 0.6), by - head * Math.sin(angle + side * 0.6));
    }
  }
  context.lineCap = 'round';
  context.lineJoin = 'round';
  for (const [style, wide] of [[INK, line * 1.9], [color, line]] as const) {
    context.strokeStyle = style;
    context.lineWidth = wide;
    context.stroke(path);
  }
  return image;
}

/** A szöveg képe egy adott méretű videóhoz. A betűk már legyenek betöltve. */
export function paintTitle({ style, text, sub, color, sign }: TitleLook, width: number, height: number): TitleImage {
  if (sign) return paintSign(sign, color, width, height);
  const unit = Math.min(width, height);
  const portrait = height > width;
  const pen = ruler();
  const measure = (line: string, font: string) => {
    pen.font = font;
    return pen.measureText(line).width;
  };

  if (isSpeech(style)) {
    const { lines, size, step, top, bottom, measure: wideOf } = captionLayout(style, text, width, height);
    const wide = Math.max(...lines.map(wideOf));
    const edge = size * 0.22;
    const { image, context } = sheet((width - wide) / 2 - edge, top - edge, (width + wide) / 2 + edge, bottom + edge, width, height);
    inkPen(context, size, color);
    context.textAlign = 'center';
    lines.forEach((line, i) => context.strokeText(line, width / 2, top + i * step + size * 0.84));
    lines.forEach((line, i) => context.fillText(line, width / 2, top + i * step + size * 0.84));
    return image;
  }

  if (style === 'big') {
    const font = (size: number) => `800 ${size}px ${DISPLAY}`;
    const { size, lines } = fitText(text, width * 0.84, unit * 0.65, (line, s) => measure(line, font(s)));
    const step = size * 1.06;
    const wide = Math.max(...lines.map((line) => measure(line, font(size))));
    const edge = size * 0.2;
    const top = (height - step * lines.length) / 2;
    const { image, context } = sheet((width - wide) / 2 - edge, top - edge, (width + wide) / 2 + edge, top + step * lines.length + edge, width, height);
    context.font = font(size);
    context.textAlign = 'center';
    context.lineJoin = 'round';
    context.lineWidth = size * 0.2;
    context.strokeStyle = INK;
    context.fillStyle = color;
    lines.forEach((line, i) => context.strokeText(line, width / 2, top + i * step + size * 0.84));
    lines.forEach((line, i) => context.fillText(line, width / 2, top + i * step + size * 0.84));
    return image;
  }

  const main = text.trim();
  const second = sub.trim();
  const fonts = (size: number) => [`800 ${size}px ${DISPLAY}`, `600 ${size * 0.62}px ${TEXT}`] as const;
  const wideAt = (size: number) => Math.max(measure(main, fonts(size)[0]), second ? measure(second, fonts(size)[1]) : 0);
  const normal = unit * 0.062;
  const size = normal * Math.min(1, (width * 0.8) / wideAt(normal));
  const [big, small] = fonts(size);
  const [bar, side, pad] = [size * 0.18, size * 0.5, size * 0.4];
  const left = width * 0.06;
  // Álló videónál a Shorts gombjai és leírása az alsó negyedet takarják.
  const bottom = height * (portrait ? 0.74 : 0.9);
  const tall = pad * 2 + size * 0.78 + (second ? size * 0.86 : 0);
  const top = bottom - tall;
  const right = left + bar + side * 2 + wideAt(size);
  const { image, context } = sheet(left, top, right, bottom, width, height);
  context.fillStyle = 'rgb(13 21 27 / 0.86)';
  context.fillRect(left, top, right - left, tall);
  context.fillStyle = color;
  context.fillRect(left, top, bar, tall);
  context.fillStyle = '#fff';
  context.font = big;
  context.fillText(main, left + bar + side, top + pad + size * 0.74);
  if (second) {
    context.font = small;
    context.fillStyle = '#d5dde2';
    context.fillText(second, left + bar + side, top + pad + size * 1.56);
  }
  return image;
}

/** Az összes cím képe a mentéshez, amit a munkaszál már betűk nélkül rá tud tenni a videóra. */
export async function renderTitles(placed: readonly PlacedTitle[], width: number, height: number): Promise<TitleRaster[]> {
  await loadTitleFonts(placed.map(({ title }) => title));
  return placed.flatMap((item) => paintPlaced(item, width, height)).map(({ from, to, still, image: { canvas, x, y } }) => {
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    return { from, to, still, x, y, width: canvas.width, height: canvas.height, data: data as Uint8ClampedArray<ArrayBuffer> };
  });
}

/** Mennyivel van épp lejjebb a helyénél; páros képpont. */
export const dropPixels = (drop: number, width: number, height: number) => 2 * Math.round((drop * Math.min(width, height)) / 2);

/** Az adott pillanatban látszó címek egy vászonra. */
export function drawTitles(
  context: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
  items: readonly { from: number; to: number; still?: boolean; image: TitleImage }[], time: number, width: number, height: number,
) {
  for (const item of items) {
    const motion = titleMotion(item, time);
    if (!motion) continue;
    context.globalAlpha = motion.alpha;
    context.drawImage(item.image.canvas, item.image.x, item.image.y + dropPixels(motion.drop, width, height));
  }
  context.globalAlpha = 1;
}

/** A munkaszálban: a megkapott képpontokból újra rajzolható vászon. */
export function toImage({ data, width, height, x, y }: TitleRaster): TitleImage {
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d')!.putImageData(new ImageData(data, width, height), 0, 0);
  return { canvas, x, y };
}
