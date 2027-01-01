import type { Source } from '../model/types';
import { newId } from '../model/timeline';
import { openMedia } from './open';

const isPhoto = (file: File) => file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|avif|heic|heif|bmp)$/i.test(file.name);

async function probePhoto(file: File): Promise<Source> {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('Ezt a képet ez a böngésző nem tudja megnyitni. JPG vagy PNG biztosan jó.'); });
  const { width, height } = bitmap;
  bitmap.close();
  return { id: newId(), file, url: URL.createObjectURL(file), name: file.name.replace(/\.[^.]+$/, ''), duration: 0, width, height, frameRate: 30, hasAudio: false, still: true };
}

/** Egy videó vagy fotó adatai. */
export async function probe(file: File): Promise<Source> {
  if (isPhoto(file)) return probePhoto(file);
  const { input, video, audio } = await openMedia(file);
  try {
    const [width, height, duration, stats] = await Promise.all([
      video.getDisplayWidth(),
      video.getDisplayHeight(),
      video.computeDuration(),
      video.computePacketStats(60),
    ]);
    if (!(duration > 0)) throw new Error('A videó hossza nem olvasható ki.');
    return {
      id: newId(),
      file,
      url: URL.createObjectURL(file),
      name: file.name.replace(/\.[^.]+$/, ''),
      duration,
      width,
      height,
      frameRate: Math.min(240, Math.max(1, Math.round(stats.averagePacketRate * 1000) / 1000)) || 30,
      hasAudio: audio !== null,
    };
  } finally {
    input.dispose();
  }
}
