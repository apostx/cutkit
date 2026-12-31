import type { Source } from '../model/types';
import { newId } from '../model/timeline';
import { openMedia } from './open';

export async function probe(file: File): Promise<Source> {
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
