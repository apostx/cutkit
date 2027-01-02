import { probe } from '../media/probe';
import { newId } from '../model/timeline';
import type { Clip, Source } from '../model/types';
import { madeName } from '../project/store';
import { ownFolder } from '../project/disk';
import { ExportCanceled, ownDestination, startExport, type ExportSettings } from './client';

/**
 * Egy darab átalakított másolata új felvételként (pl. megfordítva). Így az előnézet is folyamatos, és a többi funkció
 * nem is tud róla, hogy ez nem eredeti videó. A böngésző tárhelyén marad meg, a vágással együtt.
 */
export async function derive(
  clip: Clip, source: Source, { suffix, ...how }: { suffix: string } & Pick<ExportSettings, 'reverse' | 'steady' | 'key' | 'matte' | 'behind' | 'grain' | 'split' | 'warp' | 'smooth'>,
  signal: AbortSignal, onProgress: (ratio: number) => void,
): Promise<Source> {
  const id = newId();
  const name = madeName(id);
  const even = (n: number) => Math.round(n / 2) * 2;
  const [width, height] = [even(source.width), even(source.height)];
  const original = (source.file.size * 8) / source.duration;
  const job = startExport({
    segments: [{ sourceId: source.id, in: clip.in, out: clip.out, muted: !!how.reverse || !!how.warp || !!how.smooth || !(source.hasAudio || source.dub) }], sources: new Map([[source.id, source]]),
    destination: await ownDestination(name), smart: false, enhance: null, picture: false, zoom: null, music: null,
    titles: [], inserts: [], covers: [], ghosts: [], sounds: [],
    // Ezt mentéskor még egyszer kódolhatjuk, ezért bőkezűbb.
    precise: { width, height, bitrate: Math.round(Math.min(Math.max(width * height * Math.min(source.frameRate, 60) ** 0.75 * 0.7, 3e6), Math.max(original * 3, 6e6))) },
    onProgress: (done, total) => onProgress(Math.min(1, done / total)), onAnalysis: () => {}, ...how,
  });
  signal.addEventListener('abort', () => job.cancel());
  try {
    const file = (await job.result)!;
    if (signal.aborted) throw new ExportCanceled();
    return { ...(await probe(new File([file], `${source.name} (${suffix}).mp4`, { type: 'video/mp4' }))), id, name: source.name, made: true, origin: { id: source.id, in: clip.in, out: clip.out } };
  } catch (error) {
    await (await ownFolder())?.removeEntry(name).catch(() => {});
    throw error;
  }
}
