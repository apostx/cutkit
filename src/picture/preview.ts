import { CanvasSink, type InputVideoTrack } from 'mediabunny';
import { sourceTimeAt, type PlacedSegment } from '../audio/pcm';
import { openMedia } from '../media/open';
import type { Source } from '../model/types';
import { correctionAt } from './analyze';
import { impact } from './correction';
import { hdrPainter } from './hdr';
import { PictureRenderer } from './renderer';

export interface PicturePreview {
  before: OffscreenCanvas;
  after: OffscreenCanvas;
  /** 0–1: mennyit változik a kép. */
  impact: number;
}

/** Egyetlen képkocka a forrásból, kicsinyítve. */
export async function grabFrame(track: InputVideoTrack, time: number, maxWidth: number): Promise<OffscreenCanvas> {
  if (!(await track.canDecode())) throw new Error('Ezt a videót a böngésző nem tudja kicsomagolni.');
  const width = Math.min(maxWidth, await track.getDisplayWidth());
  const frame = (await new CanvasSink(track, { width }).getCanvas(time))?.canvas;
  if (!frame) throw new Error('Ez a képkocka nem olvasható.');
  const copy = new OffscreenCanvas(frame.width, frame.height);
  const context = copy.getContext('2d')!;
  context.drawImage(frame, 0, 0);
  const lift = await hdrPainter(track);
  lift?.apply(context);
  lift?.close();
  return copy;
}

/** A lejátszófejnél lévő kocka eredetiben és javítva, ugyanazzal a feldolgozással, mint a mentés. */
export async function previewPicture(
  sound: PlacedSegment[], outTime: number, sources: Map<string, Source>, signal: AbortSignal,
): Promise<PicturePreview> {
  // Az intrón és az outrón nem javítunk, ezért helyettük a felvétel legközelebbi kockája látszik.
  const own = sound.filter((s) => !s.fixed);
  const list = own.length ? own : sound;
  const segment = list.filter((s) => s.outStart <= outTime + 1e-4).pop() ?? list[0];
  const time = Math.min(Math.max(segment.start, sourceTimeAt(segment, outTime)), segment.end - 0.01);
  const media = await openMedia(sources.get(segment.sourceId)!.file);
  try {
    const before = await grabFrame(media.video, time, 960);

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
