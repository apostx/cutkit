import type { Hdr, Source } from '../model/types';
import { newId } from '../model/timeline';
import { reader } from './lazy';

const isPhoto = (file: File) => file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|avif|heic|heif|bmp)$/i.test(file.name);

async function probePhoto(file: File): Promise<Source> {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('Ezt a képet ez a böngésző nem tudja megnyitni. JPG vagy PNG biztosan jó.'); });
  const { width, height } = bitmap;
  bitmap.close();
  return { id: newId(), file, url: URL.createObjectURL(file), name: file.name.replace(/\.[^.]+$/, ''), duration: 0, width, height, frameRate: 30, hasAudio: false, still: true };
}

const isSound = (file: File) => file.type.startsWith('audio/') || /\.(mp3|m4a|wav|ogg|oga|opus|flac|aac)$/i.test(file.name);

async function probeSound(file: File): Promise<Source> {
  const { input, audio } = await (await reader()).openSong(file);
  try {
    const duration = await audio.computeDuration();
    if (!(duration > 0)) throw new Error('A hang hossza nem olvasható ki.');
    return { id: newId(), file, url: URL.createObjectURL(file), name: file.name.replace(/\.[^.]+$/, ''), duration, width: 0, height: 0, frameRate: 30, hasAudio: true, sound: true };
  } finally {
    input.dispose();
  }
}

/** Egy videó, fotó vagy hang adatai. */
export async function probe(file: File): Promise<Source> {
  if (isPhoto(file)) return probePhoto(file);
  if (isSound(file)) return probeSound(file);
  const { input, video, audio } = await (await reader()).openMedia(file);
  try {
    const [width, height, duration, stats, { transfer }] = await Promise.all([
      video.getDisplayWidth(),
      video.getDisplayHeight(),
      video.computeDuration(),
      video.computePacketStats(60),
      video.getColorSpace(),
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
      ...(((transfer as string) === 'hlg' || (transfer as string) === 'pq') && { hdr: transfer as unknown as Hdr }),
    };
  } finally {
    input.dispose();
  }
}
