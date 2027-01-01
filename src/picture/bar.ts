/** Haladásjelző csík a kép szélén. */
export interface ProgressBar {
  color: string;
  place: 'top' | 'bottom';
}

export function drawBar(context: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D, { color, place }: ProgressBar, done: number, width: number, height: number) {
  const thick = Math.max(4, Math.round((Math.min(width, height) * 0.011) / 2) * 2);
  const y = place === 'top' ? 0 : height - thick;
  context.fillStyle = 'rgb(13 21 27 / 0.45)';
  context.fillRect(0, y, width, thick);
  context.fillStyle = color;
  context.fillRect(0, y, width * Math.min(1, Math.max(0, done)), thick);
}
