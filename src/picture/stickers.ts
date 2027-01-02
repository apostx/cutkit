import type { Grow, Still, Title, TrackSpot } from '../model/titles';
import { DISPLAY, INK, TEXT, sheet, type TitleImage } from './sheet';

export interface Painted {
  from: number;
  to: number;
  still: Still;
  /** Megjelenéskor felpattan. */
  pop?: boolean;
  /** Megjelenéskor kinő vagy végigfut. */
  grow?: Grow;
  /** Mozog: a kép úgy van megrajzolva, mintha a jelzett pontja a kocka közepén volna, ez viszi a helyére. */
  track?: TrackSpot[];
  image: TitleImage;
}

const ruler = () => new OffscreenCanvas(1, 1).getContext('2d')!;

/** Lista: a címe rögtön látszik, a sorai egyenként jönnek. */
export function paintList({ text, sub, color }: Title, from: number, to: number, width: number, height: number): Painted[] {
  const rows = text.split('\n').map((row) => row.trim()).filter(Boolean).slice(0, MOST_ROWS);
  const portrait = height > width;
  const unit = Math.min(width, height);
  const pen = ruler();
  const [room, gap] = [width * (portrait ? 0.84 : 0.56), unit * 0.018];
  const wide = (line: string, size: number) => {
    pen.font = `700 ${size}px ${TEXT}`;
    return pen.measureText(line).width;
  };
  let size = unit * 0.056;
  while (size > unit * 0.026 && rows.some((row) => wide(row, size) > room - size * 2.6)) size *= 0.95;
  const line = size * 1.9;
  const head = sub.trim() ? size * 1.35 : 0;
  const tall = (head ? head * 1.5 + gap : 0) + rows.length * (line + gap);
  const left = width * 0.06;
  let top = Math.max(height * 0.06, (height * (portrait ? 0.72 : 1) - tall) / 2);
  const out: Painted[] = [];
  if (head) {
    const font = `800 ${head}px ${DISPLAY}`;
    pen.font = font;
    const edge = head * 0.2;
    const { image, context } = sheet(left - edge, top - edge, left + Math.min(width * 0.9, pen.measureText(sub.trim()).width) + edge, top + head * 1.3 + edge, width, height);
    Object.assign(context, { font, lineJoin: 'round', lineWidth: head * 0.2, strokeStyle: INK, fillStyle: '#ffffff' });
    context.strokeText(sub.trim(), left, top + head, width * 0.9);
    context.fillText(sub.trim(), left, top + head, width * 0.9);
    out.push({ from, to, still: false, image });
    top += head * 1.5 + gap;
  }
  // Az utolsó sornak is legyen ideje látszani.
  const step = rows.length > 1 ? Math.min(2.5, ((to - from) * 0.65) / (rows.length - 1)) : 0;
  rows.forEach((row, i) => {
    const y = top + i * (line + gap);
    const right = left + Math.min(room, wide(row, size) + size * 2.6);
    const { image, context } = sheet(left, y, right, y + line, width, height);
    context.fillStyle = 'rgb(13 21 27 / 0.86)';
    context.beginPath();
    context.roundRect(left, y, right - left, line, size * 0.4);
    context.fill();
    context.fillStyle = color;
    context.beginPath();
    context.arc(left + size * 0.95, y + line / 2, size * 0.28, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = '#ffffff';
    context.font = `700 ${size}px ${TEXT}`;
    context.textBaseline = 'middle';
    context.fillText(row, left + size * 1.7, y + line / 2 + size * 0.05, room - size * 2.6);
    const start = from + (head ? 0.4 : 0) + i * step;
    if (start < to) out.push({ from: start, to, still: false, image });
  });
  return out;
}
export const MOST_ROWS = 6;

/** Visszaszámláló: másodpercenként egy szám. */
export function paintCount({ text, color }: Title, from: number, to: number, width: number, height: number): Painted[] {
  const count = Math.max(1, Math.round(Number(text)) || 3);
  const size = Math.min(width, height) * 0.46;
  const font = `800 ${size}px ${DISPLAY}`;
  return Array.from({ length: count }, (_, i): Painted | null => {
    const [start, end] = [from + i, Math.min(to, from + i + 1)];
    if (end <= start) return null;
    const digit = String(count - i);
    const pen = ruler();
    pen.font = font;
    const half = pen.measureText(digit).width / 2 + size * 0.14;
    const { image, context } = sheet(width / 2 - half, height / 2 - size * 0.62, width / 2 + half, height / 2 + size * 0.62, width, height);
    Object.assign(context, { font, textAlign: 'center', lineJoin: 'round', lineWidth: size * 0.14, strokeStyle: INK, fillStyle: color });
    context.strokeText(digit, width / 2, height / 2 + size * 0.34);
    context.fillText(digit, width / 2, height / 2 + size * 0.34);
    return { from: start, to: end, still: true, image };
  }).filter((p) => p !== null);
}

const THUMB = 'M7 21H3.500V10.500H7zM8.500 21V10.300L12.600 2c1.700.2 2.800 1.600 2.500 3.300L14.400 9h5c1.400 0 2.400 1.300 2.100 2.600l-1.700 7.600c-.2 1-1.100 1.800-2.200 1.800z';
const POINTER = 'M0 0v17l4.200-4 2.900 6.600 2.900-1.300-2.900-6.400h5.900z';

/** Mikor nyomódik meg a gomb a megjelenés után, és meddig tart a lenyomás. */
const PRESS = 1.5;
const HELD = 0.14;

/** „Tetszik” és „Feliratkozás” gomb, amit egy kurzor meg is nyom. `text` a gomb felirata, `sub` a megnyomás utáni. */
export function paintSticker({ text, sub, sticker = 'subscribe' }: Title, from: number, to: number, width: number, height: number): Painted[] {
  const unit = Math.min(width, height);
  const size = unit * (height > width ? 0.05 : 0.055);
  const tall = size * 2.1;
  const pen = ruler();
  const font = `700 ${size}px ${TEXT}`;
  pen.font = font;
  const [before, after] = [text.trim() || 'Feliratkozás', sub.trim() || 'Feliratkoztál'];
  const pill = Math.max(pen.measureText(before).width, pen.measureText(`✓ ${after}`).width) + size * 2;
  const [hasLike, hasPill] = [sticker !== 'subscribe', sticker !== 'like'];
  const left = width * 0.06;
  // Álló videónál a Shorts gombjai és leírása alul takarnak.
  const top = height * (height > width ? 0.6 : 0.8);
  const pillLeft = left + (hasLike ? tall * 1.3 : 0);
  const out: Painted[] = [];
  const canvas = () => sheet(left - size, top - size, pillLeft + (hasPill ? pill : 0) + size, top + tall + size * 1.6, width, height);
  const scaled = (context: OffscreenCanvasRenderingContext2D, x: number, y: number, scale: number, draw: () => void) => {
    context.save();
    context.translate(x, y);
    context.scale(scale, scale);
    context.translate(-x, -y);
    draw();
    context.restore();
  };
  /** A két gomb egy adott állapotban; a `like` és a `done` mondja meg, melyik van már megnyomva. */
  const state = (like: number, done: boolean, scale: number, likeScale: number): TitleImage => {
    const { image, context } = canvas();
    context.shadowColor = 'rgb(0 0 0 / 0.35)';
    context.shadowBlur = size * 0.5;
    context.shadowOffsetY = size * 0.15;
    if (hasLike) {
      const [cx, cy] = [left + tall / 2, top + tall / 2];
      scaled(context, cx, cy, likeScale, () => {
        context.fillStyle = like ? '#4aa8ff' : '#ffffff';
        context.beginPath();
        context.arc(cx, cy, tall / 2, 0, Math.PI * 2);
        context.fill();
        context.shadowColor = 'transparent';
        context.translate(cx - size * 0.62, cy - size * 0.66);
        context.scale((size * 1.24) / 24, (size * 1.24) / 24);
        context.fillStyle = like ? '#ffffff' : INK;
        context.fill(new Path2D(THUMB));
      });
      context.shadowColor = 'rgb(0 0 0 / 0.35)';
    }
    if (hasPill) {
      scaled(context, pillLeft + pill / 2, top + tall / 2, scale, () => {
        context.fillStyle = done ? '#e6eaed' : '#ff2b2b';
        context.beginPath();
        context.roundRect(pillLeft, top, pill, tall, tall / 2);
        context.fill();
        context.shadowColor = 'transparent';
        context.fillStyle = done ? INK : '#ffffff';
        Object.assign(context, { font, textAlign: 'center', textBaseline: 'middle' });
        context.fillText(done ? `✓ ${after}` : before, pillLeft + pill / 2, top + tall / 2 + size * 0.05);
      });
    }
    return image;
  };
  const pointer = (x: number, y: number): TitleImage => {
    const { image, context } = sheet(x - size * 0.2, y - size * 0.2, x + size * 1.5, y + size * 1.8, width, height);
    context.translate(x, y);
    context.scale((size * 1.4) / 20, (size * 1.4) / 20);
    Object.assign(context, { fillStyle: '#ffffff', strokeStyle: INK, lineWidth: 2.4, lineJoin: 'round' });
    const path = new Path2D(POINTER);
    context.stroke(path);
    context.fill(path);
    return image;
  };
  const add = (a: number, b: number, still: Still, image: TitleImage) => {
    if (from + a < to - 1e-3) out.push({ from: from + a, to: Math.min(to, from + b), still, image });
  };
  const like = [left + tall * 0.55, top + tall * 0.55] as const;
  const subscribe = [pillLeft + pill * 0.62, top + tall * 0.6] as const;
  const targets = [...(hasLike ? [like] : []), ...(hasPill ? [subscribe] : [])];
  const end = to - from;
  // Az egymás utáni állapotok hézag nélkül váltják egymást.
  const press = targets.map((_, i) => PRESS + i * 0.9);
  const likeAt = hasLike ? press[0] : Infinity;
  const pillAt = hasPill ? press[press.length - 1] : Infinity;
  const first = Math.min(likeAt, pillAt);
  add(0, first, 'in', state(0, false, 1, 1));
  press.forEach((at, i) => {
    const isLike = targets[i] === like;
    const liked = at > likeAt ? 1 : 0;
    const next = press[i + 1] ?? end;
    add(at, at + HELD, true, state(liked, false, isLike ? 1 : 0.94, isLike ? 0.88 : 1));
    const [nowLiked, nowDone] = [isLike || liked ? 1 : 0, !isLike];
    add(at + HELD, at + HELD + 0.1, true, state(nowLiked, nowDone, isLike ? 1 : 1.04, isLike ? 1.16 : 1));
    add(at + HELD + 0.1, next, press[i + 1] ? true : 'out', state(nowLiked, nowDone, 1, 1));
  });
  // A kurzor alulról érkezik, gombról gombra megy, aztán eltűnik.
  const path = [[targets[0][0] + tall * 1.4, top + tall * 2.2] as const, ...targets];
  path.slice(1).forEach((to2, i) => {
    const from2 = path[i];
    const arrive = press[i] - 0.06;
    const FRAMES = 10;
    for (let k = 0; k < FRAMES; k++) {
      const t = 1 - (1 - (k + 1) / FRAMES) ** 2;
      add(arrive - 0.35 + (k * 0.35) / FRAMES, arrive - 0.35 + ((k + 1) * 0.35) / FRAMES, true, pointer(from2[0] + (to2[0] - from2[0]) * t, from2[1] + (to2[1] - from2[1]) * t));
    }
    const leave = i + 2 < path.length ? press[i + 1] - 0.41 : press[i] + 0.5;
    add(arrive, leave, true, pointer(to2[0], to2[1]));
  });
  return out.sort((a, b) => a.from - b.from);
}

/** Lista szövegéhez: hány sor fér ki. */
export const rowsOf = (text: string) => text.split('\n').filter((row) => row.trim()).length;
