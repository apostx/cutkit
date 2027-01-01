import { isWhole, viewMatrix, type Matrix, type View } from '../model/view';

type Context = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

/** Mozgatva, forgatva és nagyítva rajzolja a képet egy ugyanakkora vászonra. */
export function drawMoved(context: Context, picture: CanvasImageSource, { a, b, c, d, e, f }: Matrix, width: number, height: number) {
  context.save();
  context.imageSmoothingQuality = 'high';
  context.transform(a, b, c, d, e, f);
  context.drawImage(picture, 0, 0, width, height);
  context.restore();
}

/** A képet igazítva rajzolja egy ugyanakkora vászonra. */
export function drawView(context: Context, picture: CanvasImageSource, view: View | undefined, width: number, height: number) {
  if (view && !isWhole(view)) drawMoved(context, picture, viewMatrix(view, width, height), width, height);
  else context.drawImage(picture, 0, 0, width, height);
}
