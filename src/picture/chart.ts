import { mostRows, parseChart } from '../model/chart';
import type { Title } from '../model/titles';
import { DISPLAY, INK, TEXT, sheet } from './sheet';
import type { Painted } from './stickers';

const PAPER = 'rgb(13 21 27 / 0.88)';
const [WORDS, QUIET, RULE] = ['#ffffff', '#c3ced6', 'rgb(195 206 214 / 0.45)'];
/** Ennyi idő alatt nő ki egy oszlop, és ennyivel később indul a következő. */
const [GROW, STAGGER, DRAW] = [0.6, 0.12, 1.2];

const ruler = () => new OffscreenCanvas(1, 1).getContext('2d')!;

/** Diagram a képen: a háttere és a feliratai rögtön látszanak, az oszlopok kinőnek, a vonal végigfut, a számok a végén jönnek. */
export function paintChart({ text, sub, color, chart = 'column' }: Title, from: number, to: number, width: number, height: number): Painted[] {
  const rows = parseChart(text).rows.slice(0, mostRows(chart));
  if (rows.length === 0) return [];
  const portrait = height > width;
  const unit = Math.min(width, height);
  const pen = ruler();
  const measure = (line: string, font: string) => {
    pen.font = font;
    return pen.measureText(line).width;
  };
  /** Akkora betű, amivel mindegyik belefér; a túl hosszú végét levágja. */
  const fit = (lines: readonly string[], room: number, size: number, least: number, font: (size: number) => string) => {
    let now = size;
    while (now > least && lines.some((line) => measure(line, font(now)) > room)) now *= 0.95;
    return { size: now, font: font(now), lines: lines.map((line) => {
      let short = line;
      while (short.length > 1 && measure(short === line ? line : `${short}…`, font(now)) > room) short = short.slice(0, -1).trimEnd();
      return short === line ? line : `${short}…`;
    }) };
  };

  const [wide, tall] = portrait ? [width * 0.88, height * 0.42] : [width * 0.66, height * 0.62];
  const [left, top] = [(width - wide) / 2, (height - tall) * (portrait ? 0.42 : 0.5)];
  const pad = unit * 0.045;
  const [right, bottom] = [left + wide, top + tall];
  const small = (size: number) => `600 ${size}px ${TEXT}`;
  const strong = (size: number) => `700 ${size}px ${TEXT}`;
  const head = sub.trim() ? fit([sub.trim()], wide - 2 * pad, unit * 0.052, unit * 0.03, (size) => `800 ${size}px ${DISPLAY}`) : null;
  const plotTop = top + pad + (head ? head.size * 1.55 : 0);

  const base = sheet(left, top, right, bottom, width, height);
  const { context } = base;
  context.fillStyle = PAPER;
  context.beginPath();
  context.roundRect(left, top, wide, tall, unit * 0.022);
  context.fill();
  if (head) {
    context.fillStyle = WORDS;
    context.font = head.font;
    context.fillText(head.lines[0], left + pad, top + pad + head.size * 0.82);
  }
  const out: Painted[] = [{ from, to, still: false, image: base.image }];
  /** Ami később jelenik meg; rövid diagramnál minden arányosan gyorsabb. */
  const whole = (chart === 'line' ? DRAW : GROW + STAGGER * (rows.length - 1)) + 0.3;
  const pace = Math.min(1, ((to - from) * 0.7) / whole);
  const add = (at: number, item: Omit<Painted, 'from' | 'to'>) => {
    const start = from + at * pace;
    if (start < to - 0.05) out.push({ ...item, from: start, to });
  };
  const note = (words: string, font: string, x: number, y: number, size: number, align: CanvasTextAlign, at: number) => {
    const half = measure(words, font) + size * 0.4;
    const [a, b] = align === 'center' ? [x - half / 2, x + half / 2] : align === 'right' ? [x - half, x + size * 0.2] : [x - size * 0.2, x + half];
    const made = sheet(a, y - size * 1.05, b, y + size * 0.4, width, height);
    Object.assign(made.context, { font, fillStyle: WORDS, textAlign: align });
    made.context.fillText(words, x, y);
    add(at, { still: false, image: made.image });
  };

  if (chart === 'bar') {
    const highest = Math.max(1e-9, ...rows.map((r) => r.value));
    const slot = (bottom - pad - plotTop) / rows.length;
    const thick = Math.min(slot * 0.56, unit * 0.06);
    const names = fit(rows.map((r) => r.label), wide * 0.3, Math.min(unit * 0.042, slot * 0.6), unit * 0.022, small);
    const values = fit(rows.map((r) => r.shown), wide * 0.2, Math.min(unit * 0.04, slot * 0.7), unit * 0.022, strong);
    const start = left + pad + Math.max(...names.lines.map((l) => measure(l, names.font))) + (names.lines.some(Boolean) ? unit * 0.02 : 0);
    const room = right - pad - Math.max(...values.lines.map((l) => measure(l, values.font))) - unit * 0.02 - start;
    context.fillStyle = RULE;
    context.fillRect(start - Math.max(1, unit * 0.002), plotTop, Math.max(1, unit * 0.002), bottom - pad - plotTop);
    rows.forEach((row, i) => {
      const middle = plotTop + slot * (i + 0.5);
      context.fillStyle = QUIET;
      context.font = names.font;
      context.textAlign = 'right';
      context.fillText(names.lines[i], start - unit * 0.02, middle + names.size * 0.35);
      const length = (Math.max(0, row.value) / highest) * room;
      const at = i * STAGGER;
      if (length >= 2) {
        const bar = sheet(start, middle - thick / 2, start + length, middle + thick / 2, width, height);
        bar.context.fillStyle = color;
        bar.context.beginPath();
        bar.context.roundRect(start, middle - thick / 2, length, thick, [0, Math.min(thick * 0.22, length), Math.min(thick * 0.22, length), 0]);
        bar.context.fill();
        add(at, { still: true, grow: { way: 'right', length: GROW * pace }, image: bar.image });
      }
      note(values.lines[i], values.font, start + length + unit * 0.014, middle + values.size * 0.35, values.size, 'left', at + GROW * 0.7);
    });
    return out;
  }

  const slot = (wide - 2 * pad) / rows.length;
  const names = fit(rows.map((r) => r.label), slot * 0.94, unit * 0.04, unit * 0.022, small);
  const named = names.lines.some(Boolean);
  const floor = bottom - pad - (named ? names.size * 1.6 : 0);
  const line = Math.max(1, unit * 0.002);
  context.fillStyle = RULE;
  context.fillRect(left + pad, floor, wide - 2 * pad, line);
  context.fillStyle = QUIET;
  context.font = names.font;
  context.textAlign = 'center';
  const middle = (i: number) => left + pad + slot * (i + 0.5);
  // Sok pontnál csak annyi felirat, amennyi olvasható.
  const every = chart === 'line' ? Math.ceil(rows.length / 8) : 1;
  rows.forEach((_, i) => { if (i % every === 0 || i === rows.length - 1) context.fillText(names.lines[i], middle(i), floor + names.size * 1.35); });
  const values = fit(rows.map((r) => r.shown), slot * (chart === 'line' && rows.length > 6 ? 2.4 : 0.98), unit * 0.042, unit * 0.022, strong);
  const ceiling = plotTop + values.size * 1.5;

  if (chart === 'column') {
    const highest = Math.max(1e-9, ...rows.map((r) => r.value));
    const thick = Math.min(slot * 0.62, unit * 0.13);
    rows.forEach((row, i) => {
      const rise = (Math.max(0, row.value) / highest) * (floor - ceiling);
      const x = middle(i) - thick / 2;
      const at = i * STAGGER;
      if (rise >= 2) {
        const bar = sheet(x, floor - rise, x + thick, floor, width, height);
        bar.context.fillStyle = color;
        bar.context.beginPath();
        bar.context.roundRect(x, floor - rise, thick, rise, [Math.min(thick * 0.12, rise), Math.min(thick * 0.12, rise), 0, 0]);
        bar.context.fill();
        add(at, { still: true, grow: { way: 'up', length: GROW * pace }, image: bar.image });
      }
      note(values.lines[i], values.font, middle(i), floor - rise - values.size * 0.42, values.size, 'center', at + GROW * 0.7);
    });
    return out;
  }

  const [low, high] = [Math.min(...rows.map((r) => r.value)), Math.max(...rows.map((r) => r.value))];
  const span = high - low || 1;
  const depth = floor - values.size * 0.9;
  const points = rows.map((row, i) => ({ x: middle(i), y: depth - ((row.value - low) / span) * (depth - ceiling) }));
  const thick = unit * 0.008;
  const edge = thick * 2.6;
  const sweep = sheet(points[0].x - edge, ceiling - edge, points[points.length - 1].x + edge, depth + edge, width, height);
  Object.assign(sweep.context, { strokeStyle: color, lineWidth: thick, lineJoin: 'round', lineCap: 'round' });
  sweep.context.beginPath();
  points.forEach(({ x, y }, i) => (i ? sweep.context.lineTo(x, y) : sweep.context.moveTo(x, y)));
  sweep.context.stroke();
  add(0, { still: true, grow: { way: 'reveal', length: DRAW * pace }, image: sweep.image });
  // Sok adatnál csak az eleje, a vége és a két szélső érték kap számot.
  const told = new Set(rows.length <= 6 ? rows.keys() : [0, rows.length - 1, rows.findIndex((r) => r.value === high), rows.findIndex((r) => r.value === low)]);
  points.forEach(({ x, y }, i) => {
    if (!told.has(i)) return;
    const at = DRAW * (rows.length > 1 ? i / (rows.length - 1) : 1) * 0.92;
    const dot = sheet(x - edge, y - edge, x + edge, y + edge, width, height);
    for (const [fill, radius] of [[INK, thick * 2], [color, thick * 1.35]] as const) {
      dot.context.fillStyle = fill;
      dot.context.beginPath();
      dot.context.arc(x, y, radius, 0, Math.PI * 2);
      dot.context.fill();
    }
    add(at, { still: 'in', image: dot.image });
    // Völgyben alatta, máshol fölötte: így a vonal nem megy át a számon.
    const [before, after] = [points[i - 1]?.y ?? y, points[i + 1]?.y ?? y];
    const valley = before < y - 1 && after < y - 1;
    // Lejtőn a vonal magasabb oldalával ellentétesen, félre húzva.
    const aside = valley ? 0 : after < y - 1 ? -1 : before < y - 1 ? 1 : 0;
    const shift = aside * (measure(values.lines[i], values.font) / 2 - values.size * 0.1);
    note(values.lines[i], values.font, Math.max(left + pad * 0.4 + measure(values.lines[i], values.font) / 2, Math.min(right - pad * 0.4 - measure(values.lines[i], values.font) / 2, x + shift)), valley ? y + values.size * 1.3 : y - values.size * 0.7, values.size, 'center', at);
  });
  return out;
}
