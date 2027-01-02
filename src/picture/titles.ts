import { growth, isSpeech, popScale, spokenWords, titleMotion, type Grow, type PlacedTitle, type Sign, type Spot, type Still, type TitleLook, type TitleStyle, type TrackSpot, trackAt } from '../model/titles';
import { paintChart } from './chart';
import { loadQr, paintQr, paintTag, paintTyped } from './labels';
import { fitText } from './fit';
import { within } from './inserts';
import { DISPLAY, INK, TEXT, sheet, type TitleImage } from './sheet';
import { paintCount, paintList, paintSticker, type Painted } from './stickers';

export type { TitleImage };

/** Kész szövegkép; a helye és a mérete páros, mert a videó színei kétképpontos rácson vannak. */
export interface TitleRaster {
  from: number;
  to: number;
  /** Nem úszik be, hanem egyszerre jelenik meg. */
  still: Still;
  /** Megjelenéskor felpattan. */
  pop?: boolean;
  /** Megjelenéskor kinő vagy végigfut. */
  grow?: Grow;
  /** Mozog a képen. */
  track?: TrackSpot[];
  /** Az egész réteg átlátszósága, 0–1. */
  opacity?: number;
  x: number;
  y: number;
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}

/** Minden, ami a címek rajzolásához kell és külön töltődik: a betűk, és ha van, a QR-kód készítője. */
export const loadTitleFonts = (looks: readonly TitleLook[]) => Promise.all([...looks.flatMap(({ text, sub }) => [
  document.fonts.load(`800 40px ${DISPLAY}`, text), document.fonts.load(`600 40px ${TEXT}`, sub || ' '),
]), ...(looks.some(({ style }) => style === 'qr') ? [loadQr()] : [])]);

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

/** Világos háttéren sötét, sötéten fehér betű. */
const readable = (background: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(background.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 140 ? INK : '#ffffff';
};

/** A felirat egyetlen szava más színnel, vagy színes dobozban, pontosan a sorban elfoglalt helyén. */
function paintSpokenWord(style: TitleStyle, text: string, index: number, color: string, width: number, height: number, box = false): TitleImage | null {
  const { lines, size, step, top, measure } = captionLayout(style, text, width, height);
  let before = 0;
  for (const [row, line] of lines.entries()) {
    const words = line.split(' ');
    const word = words[index - before];
    if (index - before < words.length) {
      const left = width / 2 - measure(line) / 2 + (measure(words.slice(0, index - before + 1).join(' ')) - measure(word));
      const base = top + row * step + size * 0.84;
      const edge = size * (box ? 0.24 : 0.14);
      const { image, context } = sheet(left - edge, base - size * 0.95, left + measure(word) + edge, base + size * 0.3, width, height);
      if (box) {
        context.fillStyle = color;
        context.beginPath();
        context.roundRect(left - size * 0.18, base - size * 0.86, measure(word) + size * 0.36, size * 1.1, size * 0.2);
        context.fill();
        context.font = `800 ${size}px ${DISPLAY}`;
        context.fillStyle = readable(color);
        context.fillText(word, left, base);
        return image;
      }
      inkPen(context, size, color);
      context.strokeText(word, left, base);
      context.fillText(word, left, base);
      return image;
    }
    before += words.length;
  }
  return null;
}

/** A sor színes sávokon, soronként a szöveg szélességéhez igazítva. */
function paintBand(text: string, color: string, width: number, height: number): TitleImage {
  const { lines, size, step, top, bottom, measure } = captionLayout('caption', text, width, height);
  const wide = Math.max(...lines.map(measure));
  const pad = size * 0.32;
  const { image, context } = sheet((width - wide) / 2 - pad, top - pad, (width + wide) / 2 + pad, bottom + pad, width, height);
  context.fillStyle = color;
  lines.forEach((line, i) => {
    context.beginPath();
    context.roundRect((width - measure(line)) / 2 - pad, top + i * step - size * 0.06, measure(line) + 2 * pad, step + size * 0.04, size * 0.2);
    context.fill();
  });
  context.font = `800 ${size}px ${DISPLAY}`;
  context.textAlign = 'center';
  context.fillStyle = readable(color);
  lines.forEach((line, i) => context.fillText(line, width / 2, top + i * step + size * 0.84));
  return image;
}

/** Alapszín, ahol a stílushoz kell egy. */
const ACCENT = '#ffd23f';

/** A Shorts felirata a választott stílusban. */
function paintCaption(placed: PlacedTitle, width: number, height: number): Painted[] {
  const { from, to, title, spokenColor, captionStyle } = placed;
  const { style, text } = title;
  if (captionStyle === 'band') return [{ from, to, still: true, image: paintBand(text, spokenColor ?? ACCENT, width, height) }];
  const words = spokenWords(placed);
  const whole = { from, to, still: true as const, image: paintTitle(title, width, height) };
  if (captionStyle === 'box') {
    return [whole, ...words.flatMap((word) => {
      const image = paintSpokenWord(style, text, word.index, spokenColor ?? ACCENT, width, height, true);
      return image ? [{ from: word.from, to: word.to, still: true as const, pop: true, image }] : [];
    })];
  }
  // Szavanként jelenik meg, és ami már elhangzott, az kint marad.
  if (words.length === 0) return [whole];
  return words.flatMap((word) => {
    const [plain, bright] = [title.color, spokenColor].map((color) => (color ? paintSpokenWord(style, text, word.index, color, width, height) : null));
    return [
      ...(plain ? [{ from: bright ? word.to : word.from, to, still: true as const, pop: !bright, image: plain }] : []),
      ...(bright ? [{ from: word.from, to: word.to, still: true as const, pop: true, image: bright }] : []),
    ].filter((item) => item.to - item.from > 0.005);
  });
}

/** Az összetartozó képek közös kerete, képpontban. */
function boundsOf(items: readonly Painted[]) {
  const edges = items.filter(({ track }) => !track).map(({ image: { canvas, x, y } }) => [x, y, x + canvas.width, y + canvas.height]);
  return { left: Math.min(...edges.map((e) => e[0])), top: Math.min(...edges.map((e) => e[1])), right: Math.max(...edges.map((e) => e[2])), bottom: Math.max(...edges.map((e) => e[3])) };
}

/** Hol van a cím, ha senki sem húzta el: innen indul a mozgatás. */
export function usualSpot(placed: PlacedTitle, width: number, height: number): Spot {
  const { left, top, right, bottom } = boundsOf(paintUsual({ ...placed, title: { ...placed.title, spot: undefined } }, width, height));
  return { x: (left + right) / 2 / width, y: (top + bottom) / 2 / height, scale: 1 };
}

/** A kép szélén túllógó részt levágja, mert a videó saját színformátumába csak a képen belülre lehet írni. */
function inside({ canvas, x, y }: TitleImage, width: number, height: number): TitleImage | null {
  const [left, top] = [Math.max(0, x), Math.max(0, y)];
  const [right, bottom] = [Math.min(Math.floor(width / 2) * 2, x + canvas.width), Math.min(Math.floor(height / 2) * 2, y + canvas.height)];
  if (right - left < 2 || bottom - top < 2) return null;
  if (left === x && top === y && right === x + canvas.width && bottom === y + canvas.height) return { canvas, x, y };
  const cut = new OffscreenCanvas(right - left, bottom - top);
  cut.getContext('2d')!.drawImage(canvas, x - left, y - top);
  return { canvas: cut, x: left, y: top };
}

/** Ami egy címhez tartozik, a helyén. Saját méretnél nagyobb vagy kisebb betűvel rajzol, ezért éles marad. */
export function paintPlaced(placed: PlacedTitle, width: number, height: number): Painted[] {
  const { spot } = placed.title;
  if (!spot) return paintUsual(placed, width, height);
  const items = paintUsual(placed, width * spot.scale, height * spot.scale);
  if (items.length === 0) return [];
  const { left, top, right, bottom } = boundsOf(items);
  const [wide, tall] = [right - left, bottom - top];
  const [dx, dy] = [2 * Math.round((within(spot.x * width - wide / 2, wide, width) - left) / 2), 2 * Math.round((within(spot.y * height - tall / 2, tall, height) - top) / 2)];
  // Ami mozog, annak az útja tolódik el, nem a képe; az út a nagyított kép arányában volt megadva.
  const moved = (track: TrackSpot[]) => track.map(({ at, x, y }) => ({ at, x: x * spot.scale + dx / width + 0.5 - 0.5 * spot.scale, y: y * spot.scale + dy / height + 0.5 - 0.5 * spot.scale }));
  return items.flatMap((item) => {
    if (item.track) return [{ ...item, track: moved(item.track) }];
    const image = inside({ canvas: item.image.canvas, x: item.image.x + dx, y: item.image.y + dy }, width, height);
    return image ? [{ ...item, image }] : [];
  });
}

/** A stílus szokásos helyén: maga a szöveg, és feliratnál sorban az épp kimondott szavak. */
function paintUsual(placed: PlacedTitle, width: number, height: number): Painted[] {
  const { from, to, title, spokenColor } = placed;
  if (title.style === 'list') return paintList(title, from, to, width, height);
  if (title.style === 'count') return paintCount(title, from, to, width, height);
  if (title.style === 'sticker') return paintSticker(title, from, to, width, height);
  if (title.style === 'chart') return paintChart(title, from, to, width, height);
  if (title.style === 'typed') return paintTyped(title, from, to, width, height);
  if (title.style === 'tag') return paintTag(title, from, to, placed.track, width, height);
  if (title.style === 'qr') return paintQr(title, from, to, width, height);
  if (title.style === 'caption' && placed.captionStyle && placed.captionStyle !== 'plain') return paintCaption(placed, width, height);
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

  if (style === 'card') {
    const [font, small] = [(size: number) => `800 ${size}px ${DISPLAY}`, (size: number) => `600 ${size}px ${TEXT}`];
    const { size, lines } = fitText(text, width * 0.84, unit * 0.5, (line, s) => measure(line, font(s)));
    const under = sub.trim();
    const minor = under ? Math.min(size * 0.45, (size * 0.45 * width * 0.84) / Math.max(1, measure(under, small(size * 0.45)))) : 0;
    const step = size * 1.06;
    const tall = step * lines.length + (under ? minor * 1.7 : 0);
    const wide = Math.max(...lines.map((line) => measure(line, font(size))), under ? measure(under, small(minor)) : 0);
    const edge = size * 0.1;
    const top = (height - tall) / 2;
    const { image, context } = sheet((width - wide) / 2 - edge, top - edge, (width + wide) / 2 + edge, top + tall + edge, width, height);
    context.textAlign = 'center';
    context.fillStyle = color;
    context.font = font(size);
    lines.forEach((line, i) => context.fillText(line, width / 2, top + i * step + size * 0.84));
    if (under) {
      context.font = small(minor);
      context.globalAlpha = 0.85;
      context.fillText(under, width / 2, top + step * lines.length + minor * 1.25);
    }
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
  return placed.flatMap((item) => paintPlaced(item, width, height)).map(({ from, to, still, pop, grow, track, image: { canvas, x, y } }) => {
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    return { from, to, still, ...(pop && { pop }), ...(grow && { grow }), ...(track && { track }), x, y, width: canvas.width, height: canvas.height, data: data as Uint8ClampedArray<ArrayBuffer> };
  });
}

/** Mennyivel van épp lejjebb a helyénél; páros képpont. */
export const dropPixels = (drop: number, width: number, height: number) => 2 * Math.round((drop * Math.min(width, height)) / 2);

/** Mennyivel kell arrébb tenni egy mozgó képet: a kép kétképpontos rácsán, és úgy, hogy ne lógjon ki. */
export function trackShift(track: readonly TrackSpot[], time: number, box: { x: number; y: number; width: number; height: number }, width: number, height: number): [number, number] {
  const spot = trackAt(track, time);
  const even = (n: number) => 2 * Math.round(n / 2);
  return [even(within(box.x + (spot.x - 0.5) * width, box.width, width)) - box.x, even(within(box.y + (spot.y - 0.5) * height, box.height, height)) - box.y];
}

/** Az adott pillanatban látszó címek egy vászonra. */
export function drawTitles(
  context: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
  items: readonly { from: number; to: number; still?: Still; pop?: boolean; grow?: Grow; track?: TrackSpot[]; image: TitleImage }[], time: number, width: number, height: number,
) {
  for (const item of items) {
    const motion = titleMotion(item, time);
    if (!motion) continue;
    context.globalAlpha = motion.alpha;
    const { canvas } = item.image;
    const [sx, sy] = item.track ? trackShift(item.track, time, { ...item.image, width: canvas.width, height: canvas.height }, width, height) : [0, 0];
    const [x, y] = [item.image.x + sx, item.image.y + sy];
    const scale = item.pop ? popScale(time - item.from) : 1;
    const grown = growth(item.grow, time - item.from);
    if (grown) {
      const { width: w, height: h } = canvas;
      const [dx, dy] = [Math.round(grown.x * w), Math.round(grown.y * h)];
      const [sw, sh] = [Math.round(w * grown.visible) - Math.abs(dx), h - dy];
      if (sw > 0 && sh > 0) context.drawImage(canvas, -dx, 0, sw, sh, x, y + dy, sw, sh);
    } else if (scale !== 1) context.drawImage(canvas, x + (canvas.width * (1 - scale)) / 2, y + (canvas.height * (1 - scale)) / 2, canvas.width * scale, canvas.height * scale);
    else context.drawImage(canvas, x, y + dropPixels(motion.drop, width, height));
  }
  context.globalAlpha = 1;
}

/** A munkaszálban: a megkapott képpontokból újra rajzolható vászon. */
export function toImage({ data, width, height, x, y }: TitleRaster): TitleImage {
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d')!.putImageData(new ImageData(data, width, height), 0, 0);
  return { canvas, x, y };
}
