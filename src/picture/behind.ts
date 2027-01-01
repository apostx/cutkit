import { DISPLAY } from './sheet';
import { fitText } from './fit';

/** Nagy szöveg, ami a beszélő mögé kerül. */
export interface BehindText {
  text: string;
  color: string;
  /** A szöveg közepének magassága, 0 = a kép teteje, 1 = az alja. */
  y: number;
  /** A kép szélességének ekkora részét tölti ki, ha van elég szöveg. */
  size: number;
}

const FADE = 0.45;
/** Be- és kiúszás: átlátszóság, és hogy mennyivel van lejjebb a helyénél (a kép magasságának arányában). */
export function behindMotion(time: number, length: number): { alpha: number; drop: number } {
  const ease = (x: number) => {
    const t = Math.min(1, Math.max(0, x));
    return 1 - (1 - t) ** 3;
  };
  const edge = Math.min(FADE, length / 4);
  return { alpha: Math.min(ease(time / edge), ease((length - time) / edge)), drop: 0.06 * (1 - ease(time / edge)) };
}

/** A betűk már legyenek betöltve. */
export function paintBehind({ text, color, y, size }: BehindText, width: number, height: number): OffscreenCanvas {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d')!;
  const font = (px: number) => `800 ${px}px ${DISPLAY}`;
  const measure = (line: string, px: number) => {
    context.font = font(px);
    return context.measureText(line).width;
  };
  const { size: px, lines } = fitText(text, width * size, Math.min(width, height) * 2.4 * size, measure);
  const step = px * 0.98;
  context.font = font(px);
  context.textAlign = 'center';
  context.fillStyle = color;
  // Enyhe árnyék, hogy hasonló színű fal előtt is elváljon.
  context.shadowColor = 'rgb(0 0 0 / 0.28)';
  context.shadowBlur = px * 0.12;
  const top = y * height - (step * lines.length) / 2;
  lines.forEach((line, i) => context.fillText(line, width / 2, top + i * step + px * 0.8));
  return canvas;
}
