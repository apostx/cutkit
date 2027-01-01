export const DISPLAY = "'Bricolage Grotesque Variable', 'Figtree Variable', sans-serif";
export const TEXT = "'Figtree Variable', sans-serif";
export const INK = '#0d151b';

export interface TitleImage {
  canvas: OffscreenCanvas;
  x: number;
  y: number;
}

const down = (n: number) => Math.floor(n / 2) * 2;
const up = (n: number) => Math.ceil(n / 2) * 2;

/** Akkora vászon, amin a megadott téglalap elfér; a rajzolás a kép koordinátáiban megy. */
export function sheet(left: number, top: number, right: number, bottom: number, width: number, height: number) {
  const [x, y] = [Math.max(0, down(left)), Math.max(0, down(top))];
  const canvas = new OffscreenCanvas(Math.max(2, Math.min(down(width), up(right)) - x), Math.max(2, Math.min(down(height), up(bottom)) - y));
  const context = canvas.getContext('2d')!;
  context.translate(-x, -y);
  return { image: { canvas, x, y }, context };
}
