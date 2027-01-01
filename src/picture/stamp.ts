import { formatTime } from '../model/format';

/** Időkód a nézőpéldányra, a bal felső sarokba: erre hivatkozhat, aki véleményezi. */
export function drawStamp(context: OffscreenCanvasRenderingContext2D, time: number, width: number, height: number) {
  const size = Math.round(Math.min(width, height) * 0.06);
  const text = formatTime(time, false);
  context.font = `700 ${size}px ui-monospace, Consolas, monospace`;
  context.textBaseline = 'middle';
  const [w, h, edge] = [context.measureText(text).width + size, size * 1.7, size * 0.6];
  context.fillStyle = 'rgb(13 21 27 / 0.8)';
  context.beginPath();
  context.roundRect(edge, edge, w, h, size * 0.3);
  context.fill();
  context.fillStyle = '#ffffff';
  context.fillText(text, edge + size / 2, edge + h / 2 + size * 0.05);
  context.textBaseline = 'alphabetic';
}
