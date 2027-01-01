import { combineGrades } from '../model/grade';
import { lookOf } from '../model/looks';
import type { ThumbDesign } from '../model/thumbs';
import { locate } from '../model/timeline';
import { isWhole } from '../model/view';
import { NEUTRAL } from '../picture/correction';
import { coverCanvas, coversAt } from '../picture/covers';
import { containBox, drawFitted, hasBars } from '../picture/fill';
import { PictureRenderer, WHOLE } from '../picture/renderer';
import { composeThumbnail, encodeThumbnail, thumbnailFrame } from '../picture/thumbnail';
import { drawView } from '../picture/view';
import type { SaveProps } from './SaveDialog';

export const THUMB_NAMES = ['A', 'B', 'C'];

type Scene = Pick<SaveProps, 'clips' | 'sources' | 'covers' | 'look' | 'grades' | 'size' | 'blurEdges'>;

/** A bélyegkép alapja: a felvétel egy kockája úgy, ahogy a kész videóban látszik. Amit ott kitakart, az itt se látsszon. */
export async function thumbFrame({ clips, sources, covers, look, grades, size, blurEdges }: Scene, spot: Pick<ThumbDesign, 'sourceId' | 'time'>, at: number, width?: number): Promise<OffscreenCanvas> {
  const frame = await thumbnailFrame(sources.get(spot.sourceId)!, spot.time, width);
  coverCanvas(frame.getContext('2d')!, coversAt(covers, at, frame.width, frame.height));
  const { view, fixed } = clips[locate(clips, at)!.index];
  const [own, grade] = [lookOf(look), grades[spot.sourceId]];
  const style = fixed ? null : grade ? { id: '', name: '', matrix: own ? combineGrades(own.matrix, grade) : grade } : own;
  let done = frame;
  if (!isWhole(view) || style) {
    done = new OffscreenCanvas(frame.width, frame.height);
    drawView(done.getContext('2d')!, frame, view, frame.width, frame.height);
    if (style) {
      const renderer = new PictureRenderer(frame.width, frame.height);
      done.getContext('2d')!.drawImage(renderer.draw(done, NEUTRAL, WHOLE, style), 0, 0);
      renderer.close();
    }
  }
  const ratio = size.width / size.height;
  if (!hasBars(done.width / done.height, size.width, size.height)) return done;
  // A bélyegkép is olyan alakú legyen, mint a videó.
  const whole = new OffscreenCanvas(width ?? size.width, Math.round((width ?? size.width) / ratio));
  const context = whole.getContext('2d', { alpha: false })!;
  const box = containBox(done.width / done.height, whole.width, whole.height);
  if (blurEdges) drawFitted(context, done, done.width, done.height, whole.width, whole.height);
  else context.drawImage(done, box.x, box.y, box.width, box.height);
  return whole;
}

/** A kész képfájlok teljes méretben. `at`: a kocka helye a kész videóban. */
export async function thumbFiles(scene: Scene, wanted: readonly { design: ThumbDesign; at: number; name: string }[]): Promise<File[]> {
  const files: File[] = [];
  for (const { design, at, name } of wanted) {
    const blob = await encodeThumbnail((await composeThumbnail(await thumbFrame(scene, design, at), design)).picture);
    files.push(new File([blob], `${scene.sources.get(design.sourceId)!.name}-belyegkep${name}.jpg`, { type: 'image/jpeg' }));
  }
  return files;
}
