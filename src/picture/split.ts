import { coverBox, sliderAt, splitCells, type SplitLayout } from '../model/split';
import type { Picture } from './inserts';

type Context = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

/** Az osztott kép egy pillanata. A hiányzó kép helye sötét marad. */
export function drawSplit(context: Context, layout: SplitLayout, pictures: readonly (Picture | null)[], time: number, length: number, width: number, height: number) {
  context.fillStyle = '#101820';
  context.fillRect(0, 0, width, height);
  const cells = splitCells(layout, width, height);
  if (layout === 'slider') {
    const at = Math.round(sliderAt(time, length) * width);
    cells.forEach((cell, i) => {
      const picture = pictures[i];
      if (!picture) return;
      context.save();
      context.beginPath();
      context.rect(i === 0 ? 0 : at, 0, i === 0 ? at : width - at, height);
      context.clip();
      const from = coverBox(picture, cell);
      picture.draw(context, from.x, from.y, from.width, from.height, 0, 0, width, height);
      context.restore();
    });
    const unit = Math.min(width, height);
    context.fillStyle = '#ffffff';
    context.fillRect(at - unit * 0.004, 0, unit * 0.008, height);
    context.beginPath();
    context.arc(at, height / 2, unit * 0.04, 0, 2 * Math.PI);
    context.fill();
    context.fillStyle = '#101820';
    for (const side of [-1, 1]) {
      context.beginPath();
      context.moveTo(at + side * unit * 0.026, height / 2);
      context.lineTo(at + side * unit * 0.01, height / 2 - unit * 0.014);
      context.lineTo(at + side * unit * 0.01, height / 2 + unit * 0.014);
      context.fill();
    }
    return;
  }
  cells.forEach((cell, i) => {
    const picture = pictures[i];
    if (!picture) return;
    const from = coverBox(picture, cell);
    picture.draw(context, from.x, from.y, from.width, from.height, cell.x, cell.y, cell.width, cell.height);
  });
}
