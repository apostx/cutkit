import { coverBox, type CoverFill, type CoverShape, type PlacedCover } from '../model/covers';
import { pathAt } from '../model/path';

/** Ennyi folt marad a hosszabb oldalon: se arcot, se számot nem lehet belőle kiolvasni. */
const SPOTS = 6;

interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
  shape: CoverShape;
  fill: CoverFill;
}

export const coversAt = (covers: readonly PlacedCover[], time: number, width: number, height: number): Area[] =>
  covers.flatMap((cover) => {
    const at = time >= cover.from && time < cover.to ? pathAt(cover.path, time) : null;
    return at ? [{ ...coverBox({ shape: cover.shape, fill: cover.fill, size: at.size ?? cover.size }, at, width, height), shape: cover.shape, fill: cover.fill }] : [];
  });

const inside = (shape: CoverShape, u: number, v: number) => (shape === 'square' ? Math.abs(u) <= 1 && Math.abs(v) <= 1 : u * u + v * v <= 1);

/** Kitakarás egy vászonra rajzolt képen. */
export function coverCanvas(context: OffscreenCanvasRenderingContext2D, areas: readonly Area[]) {
  for (const { x, y, width, height, shape, fill } of areas) {
    const cell = Math.max(width, height) / SPOTS;
    const small = new OffscreenCanvas(Math.max(2, Math.ceil(width / cell)), Math.max(2, Math.ceil(height / cell)));
    small.getContext('2d')!.drawImage(context.canvas, x, y, width, height, 0, 0, small.width, small.height);
    context.save();
    context.beginPath();
    if (shape === 'round') context.ellipse(x + width / 2, y + height / 2, width / 2, height / 2, 0, 0, Math.PI * 2);
    else context.rect(x, y, width, height);
    context.clip();
    context.fillStyle = '#000';
    context.fillRect(x, y, width, height);
    if (fill === 'blur') {
      context.imageSmoothingQuality = 'high';
      context.drawImage(small, x, y, width, height);
    }
    context.restore();
  }
}

/** A videó tárolt képén a terület máshol van, ha lejátszáskor elforgatva látszik. */
function turned(area: Area, turn: number, width: number, height: number): Area {
  const { x, y, width: w, height: h } = area;
  if (turn === 90) return { ...area, x: y, y: height - x - w, width: h, height: w };
  if (turn === 180) return { ...area, x: width - x - w, y: height - y - h };
  if (turn === 270) return { ...area, x: width - y - h, y: x, width: h, height: w };
  return area;
}

/**
 * Kitakarás közvetlenül a videó színsíkjain: foltokra átlagol, majd simán visszanagyítja.
 * A területen kívül egyetlen képpont sem változik. `width` és `height` a tárolt kép mérete.
 */
export function coverPlanes(
  data: Uint8Array, layout: readonly PlaneLayout[], format: string, areas: readonly Area[],
  { width, height, turn, fullRange }: { width: number; height: number; turn: number; fullRange: boolean },
) {
  const plane = (area: Area, { offset, stride }: PlaneLayout, shift: number, pixel: number, scale: number, black: number) => {
    const [x, y, w, h] = [area.x / scale, area.y / scale, area.width / scale, area.height / scale];
    const [left, top] = [Math.max(0, Math.floor(x)), Math.max(0, Math.floor(y))];
    const [right, bottom] = [Math.min(width / scale, Math.ceil(x + w)), Math.min(height / scale, Math.ceil(y + h))];
    if (right <= left || bottom <= top) return;
    // Legalább egy képpont jusson minden foltra: üres foltnak nincs színe, zöld csíkként látszana.
    const cell = Math.max(1, Math.max(w, h) / SPOTS);
    const [columns, rows] = [Math.floor((right - left - 1) / cell) + 1, Math.floor((bottom - top - 1) / cell) + 1];
    const sums = new Float64Array(columns * rows);
    const counts = new Uint32Array(columns * rows);
    const place = (px: number, py: number) => offset + py * stride + px * pixel + shift;
    for (let py = top; py < bottom; py++) {
      const row = Math.min(rows - 1, Math.floor((py - top) / cell)) * columns;
      for (let px = left; px < right; px++) {
        const spot = row + Math.min(columns - 1, Math.floor((px - left) / cell));
        sums[spot] += data[place(px, py)];
        counts[spot]++;
      }
    }
    const spots = sums.map((sum, i) => sum / counts[i]);
    for (let py = top; py < bottom; py++) {
      const v = Math.min(rows - 1, Math.max(0, (py + 0.5 - top) / cell - 0.5));
      const [r0, fv] = [Math.floor(v), v % 1];
      const r1 = Math.min(rows - 1, r0 + 1);
      for (let px = left; px < right; px++) {
        if (!inside(area.shape, ((px + 0.5 - x) / w) * 2 - 1, ((py + 0.5 - y) / h) * 2 - 1)) continue;
        if (area.fill === 'black') {
          data[place(px, py)] = black;
          continue;
        }
        const u = Math.min(columns - 1, Math.max(0, (px + 0.5 - left) / cell - 0.5));
        const [c0, fu] = [Math.floor(u), u % 1];
        const c1 = Math.min(columns - 1, c0 + 1);
        const upper = spots[r0 * columns + c0] * (1 - fu) + spots[r0 * columns + c1] * fu;
        const lower = spots[r1 * columns + c0] * (1 - fu) + spots[r1 * columns + c1] * fu;
        data[place(px, py)] = upper * (1 - fv) + lower * fv + 0.5;
      }
    }
  };
  for (const item of areas) {
    const area = turned(item, turn, width, height);
    plane(area, layout[0], 0, 1, 1, fullRange ? 0 : 16);
    if (format === 'NV12') {
      plane(area, layout[1], 0, 2, 2, 128);
      plane(area, layout[1], 1, 2, 2, 128);
    } else {
      plane(area, layout[1], 0, 1, 2, 128);
      plane(area, layout[2], 0, 1, 2, 128);
    }
  }
}
