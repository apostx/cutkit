import { isWhole, viewMatrix, type View } from '../model/view';

/** A képet igazítva rajzolja egy ugyanakkora vászonra. */
export function drawView(
  context: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D, picture: CanvasImageSource, view: View | undefined, width: number, height: number,
) {
  context.save();
  context.imageSmoothingQuality = 'high';
  if (view && !isWhole(view)) {
    const { a, b, c, d, e, f } = viewMatrix(view, width, height);
    context.transform(a, b, c, d, e, f);
  }
  context.drawImage(picture, 0, 0, width, height);
  context.restore();
}
