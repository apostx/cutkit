import { CanvasSink } from 'mediabunny';
import type { PlacedSegment } from '../audio/pcm';
import { openMedia } from '../media/open';
import type { Source } from '../model/types';
import { correctionAt } from './analyze';
import { impact } from './correction';
import { PictureRenderer } from './renderer';

export interface PicturePreview {
  before: OffscreenCanvas;
  after: OffscreenCanvas;
  /** 0–1: mennyit változik a kép. */
  impact: number;
}

/** A lejátszófejnél lévő kocka eredetiben és javítva, ugyanazzal a feldolgozással, mint a mentés. */
export async function previewPicture(
  sound: PlacedSegment[], outTime: number, sources: Map<string, Source>, signal: AbortSignal,
): Promise<PicturePreview> {
  const segment = sound.filter((s) => s.outStart <= outTime + 1e-4).pop() ?? sound[0];
  const time = Math.min(segment.start + outTime - segment.outStart, segment.end - 0.01);
  const media = await openMedia(sources.get(segment.sourceId)!.file);
  try {
    if (!(await media.video.canDecode())) throw new Error('Ezt a videót a böngésző nem tudja kicsomagolni.');
    const width = Math.min(960, await media.video.getDisplayWidth());
    const frame = (await new CanvasSink(media.video, { width }).getCanvas(time))?.canvas;
    if (!frame) throw new Error('Ez a képkocka nem olvasható.');
    const before = new OffscreenCanvas(frame.width, frame.height);
    before.getContext('2d')!.drawImage(frame, 0, 0);

    const correction = await correctionAt(sound, segment.sourceId, time, media.video, signal);
    signal.throwIfAborted();
    const renderer = new PictureRenderer(before.width, before.height);
    const after = new OffscreenCanvas(before.width, before.height);
    after.getContext('2d')!.drawImage(renderer.draw(before, correction), 0, 0);
    renderer.close();
    return { before, after, impact: impact(correction) };
  } finally {
    media.input.dispose();
  }
}
