import type { Title, TrackSpot } from '../model/titles';
import { fitText } from './fit';
import { DISPLAY, INK, TEXT, sheet } from './sheet';
import type { Painted } from './stickers';

const ruler = () => new OffscreenCanvas(1, 1).getContext('2d')!;
const readable = (background: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(background.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 140 ? INK : '#ffffff';
};

/** Ennyi betűt ír másodpercenként; hosszú szövegnél gyorsabb, hogy maradjon idő elolvasni. */
const LETTERS = 14;
/** A kurzor villogása a végén. */
const BLINK = 0.45;

/** Betűnként megjelenő szöveg sötét lapon, a végén villogó kurzorral. */
export function paintTyped({ text, color }: Title, from: number, to: number, width: number, height: number): Painted[] {
  const pen = ruler();
  const unit = Math.min(width, height);
  const font = (size: number) => `700 ${size}px ${TEXT}`;
  const measure = (line: string, size: number) => {
    pen.font = font(size);
    return pen.measureText(line).width;
  };
  const { size, lines } = fitText(text, width * 0.76, unit * 0.42, measure);
  const step = size * 1.35;
  const wide = Math.max(...lines.map((line) => measure(line, size)));
  const [padX, padY] = [size * 0.8, size * 0.6];
  const [left, top] = [(width - wide) / 2, (height - step * lines.length) / 2];
  const paper = sheet(left - padX, top - padY, left + wide + padX, top + step * lines.length + padY, width, height);
  paper.context.fillStyle = 'rgb(13 21 27 / 0.82)';
  paper.context.beginPath();
  paper.context.roundRect(left - padX, top - padY, wide + 2 * padX, step * lines.length + 2 * padY, size * 0.35);
  paper.context.fill();
  const out: Painted[] = [{ from, to, still: false, image: paper.image }];

  const begin = from + 0.35;
  const letters = lines.reduce((sum, line) => sum + line.length, 0);
  const pace = Math.max(LETTERS, letters / Math.max(0.5, (to - begin) * 0.6));
  const caret = sheet(width / 2 - size * 0.05, height / 2 - size * 0.45, width / 2 + size * 0.05, height / 2 + size * 0.45, width, height);
  caret.context.fillStyle = color;
  caret.context.fillRect(width / 2 - size * 0.04, height / 2 - size * 0.45, size * 0.08, size * 0.9);
  let at = begin;
  lines.forEach((line, row) => {
    const y = top + row * step;
    const own = measure(line, size);
    const { image, context } = sheet(left, y, left + own + 2, y + step, width, height);
    context.font = font(size);
    context.fillStyle = color;
    context.fillText(line, left, y + size);
    const ends = Array.from(line, (_, i) => measure(line.slice(0, i + 1), size));
    const length = line.length / pace;
    // A kép széle kétképpontos rácson van, ezért a látható részt is ahhoz mérjük.
    out.push({ from: at, to, still: 'out', grow: { way: 'type', length, stops: ends.map((end) => Math.min(1, (left + end + size * 0.03 - image.x) / image.canvas.width)) }, image });
    const spot = (end: number) => ({ x: (left + end + size * 0.12) / width, y: (y + size * 0.66) / height });
    // Lépésenként ugrik, nem csúszik: minden betűnél két pont, a váltás előtt és után.
    const track = ends.flatMap((end, i): TrackSpot[] => [{ at: at + (i + 1) / pace, ...spot(end) }, { at: at + (i + 2) / pace - 1e-3, ...spot(end) }]);
    const last = row === lines.length - 1;
    out.push({ from: at, to: Math.min(to, at + length + (last ? BLINK : 0)), still: true, track: [{ at, ...spot(0) }, { at: at + 1 / pace - 1e-3, ...spot(0) }, ...track], image: caret.image });
    at += length;
    if (last) for (let t = at + 2 * BLINK; t < to - BLINK; t += 2 * BLINK) out.push({ from: t, to: Math.min(to, t + BLINK), still: true, track: [{ at: t, ...spot(own) }], image: caret.image });
  });
  return out;
}

/** Színes címke egy hegyes csúccsal, ami a követett dologra mutat. A csúcsa a kép közepén van, onnan viszi a `track`. */
export function paintTag({ text, color }: Title, from: number, to: number, track: readonly TrackSpot[] | undefined, width: number, height: number): Painted[] {
  const pen = ruler();
  const unit = Math.min(width, height);
  const size = unit * 0.046;
  const font = `700 ${size}px ${DISPLAY}`;
  pen.font = font;
  const words = text.trim().replace(/\s+/g, ' ');
  const wide = Math.min(width * 0.6, pen.measureText(words).width);
  const [x, y] = [width / 2, height / 2];
  const [tip, padX, padY] = [size * 0.7, size * 0.6, size * 0.38];
  // A csúcs egy kicsit a követett pont fölött áll meg, hogy ne takarja.
  const [bottom, gap] = [y - tip, size * 0.3];
  const top = bottom - size * 1.05 - 2 * padY;
  const { image, context } = sheet(x - wide / 2 - padX, top - gap, x + wide / 2 + padX, y, width, height);
  context.translate(0, -gap);
  context.fillStyle = color;
  context.beginPath();
  context.roundRect(x - wide / 2 - padX, top, wide + 2 * padX, bottom - top, size * 0.35);
  context.moveTo(x - tip * 0.75, bottom - 1);
  context.lineTo(x, y);
  context.lineTo(x + tip * 0.75, bottom - 1);
  context.fill();
  context.font = font;
  context.textAlign = 'center';
  context.fillStyle = readable(color);
  context.fillText(words, x, top + padY + size * 0.87, wide);
  return [{ from, to, still: false, track: [...(track?.length ? track : [{ at: from, x: 0.5, y: 0.5 }])], image }];
}

type Encode = typeof import('uqr').encode;
/** A kód készítője csak akkor töltődik be, ha van QR-kód a videóban; a `loadTitleFonts` várja meg. */
let encoder: Encode | null = null;
export const loadQr = async () => { encoder ??= (await import('uqr')).encode; };
const encode: Encode = (...args) => {
  if (!encoder) throw new Error('A QR-kód készítője még töltődik.');
  return encoder(...args);
};

/** Hány négyzet egy oldala: minél hosszabb a link, annál sűrűbb, és annál nagyobban kell mutatni. */
export function qrSize(text: string): number | null {
  try {
    return encode(text, { ecc: 'M', border: 0 }).size;
  } catch {
    return null; // túl hosszú, vagy még töltődik
  }
}

/** QR-kód fehér lapon, alatta egy rövid sorral. */
export function paintQr({ text, sub }: Title, from: number, to: number, width: number, height: number): Painted[] {
  let code: ReturnType<Encode>;
  try {
    code = encode(text.trim(), { ecc: 'M', border: 0 });
  } catch {
    return [];
  }
  const portrait = height > width;
  const unit = Math.min(width, height);
  // Egy négyzet egész számú képpont: így éles marad, és tömörítés után is olvasható.
  const cell = Math.max(2, Math.round((unit * 0.34) / code.size));
  const side = cell * code.size;
  // A szabvány szerint négy négyzetnyi fehér szél kell köré.
  const margin = 4 * cell;
  const words = sub.trim();
  const pen = ruler();
  let size = unit * 0.034;
  pen.font = `600 ${size}px ${TEXT}`;
  size *= Math.min(1, (side + margin) / Math.max(1, pen.measureText(words).width));
  const under = words ? size * 1.5 : 0;
  const [wide, tall] = [side + 2 * margin, side + 2 * margin + under];
  const even = (n: number) => 2 * Math.round(n / 2);
  const left = even(portrait ? (width - wide) / 2 : width - wide - unit * 0.06);
  const top = even(portrait ? height * 0.66 - tall : height - tall - unit * 0.1);
  const { image, context } = sheet(left, top, left + wide, top + tall, width, height);
  context.fillStyle = '#ffffff';
  context.beginPath();
  context.roundRect(left, top, wide, tall, 2 * cell);
  context.fill();
  context.fillStyle = '#000000';
  code.data.forEach((row, v) => row.forEach((dark, u) => { if (dark) context.fillRect(left + margin + u * cell, top + margin + v * cell, cell, cell); }));
  if (words) {
    context.fillStyle = INK;
    context.font = `600 ${size}px ${TEXT}`;
    context.textAlign = 'center';
    context.fillText(words, left + wide / 2, top + margin * 1.35 + side + size);
  }
  return [{ from, to, still: false, image }];
}
