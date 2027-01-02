import { waveBars, type SoundWave } from '../model/wave';

/** Lekerekített, középre tükrözött oszlopok; csendben kis pöttyök maradnak. */
export function drawWave(context: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D, { color, place }: SoundWave, levels: Uint8Array, time: number, width: number, height: number) {
  const portrait = height > width;
  const count = portrait ? 31 : 47;
  const span = width * (portrait ? 0.78 : 0.56);
  const step = span / count;
  const thick = Math.max(2, step * 0.55);
  const tall = Math.min(width, height) * (place === 'middle' ? 0.34 : 0.2);
  // Alul a feliratnak és a Shorts gombjainak is marad hely.
  const y = height * (place === 'middle' ? 0.5 : place === 'top' ? (portrait ? 0.16 : 0.17) : portrait ? 0.66 : 0.78);
  context.fillStyle = color;
  context.beginPath();
  waveBars(levels, time, count).forEach((level, i) => {
    const h = Math.max(thick, level * tall);
    context.roundRect((width - span) / 2 + i * step + (step - thick) / 2, y - h / 2, thick, h, thick / 2);
  });
  context.fill();
}
