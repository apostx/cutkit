import type { MusicVolume, Song, SongWindow } from '../audio/music';
import { anchor, locate, newId } from './timeline';
import type { Clip, Music, Source } from './types';

/** Innentől más zene szól, vagy semmilyen. A jelenethez kötődik, mint a címek. */
export interface SongPart {
  id: string;
  sourceId: string;
  time: number;
  /** A zene a források között; null, ha innentől csend van. */
  song: (Song & { mediaId: string; name: string; volume: MusicVolume }) | null;
}

/** Egy zene a kész videó [from, to) részén. */
export interface PlacedSong extends SongWindow, Song {
  /** Null a videó elejétől szóló zenénél. */
  id: string | null;
  name: string;
  file: File;
  volume: MusicVolume;
}

export function partAt(clips: readonly Clip[], time: number, song: SongPart['song']): SongPart | null {
  const position = locate(clips, time);
  return position && { id: newId(), sourceId: clips[position.index].sourceId, time: position.sourceTime, song };
}

/** A váltások helye, időrendben; ugyanott a később betett számít. */
export function placeParts(parts: readonly SongPart[], clips: readonly Clip[]): { at: number; part: SongPart }[] {
  const placed = parts.flatMap((part) => {
    const found = anchor(clips, part);
    return found ? [{ at: found.at, part }] : [];
  }).sort((a, b) => a.at - b.at);
  return placed.filter(({ at }, i) => !placed[i + 1] || placed[i + 1].at - at > 0.05);
}

/** Melyik zene mettől meddig szól. */
export function placeSongs(music: Music | null, parts: readonly SongPart[], clips: readonly Clip[], sources: ReadonlyMap<string, Source>): PlacedSong[] {
  const placed = placeParts(parts, clips);
  const out: PlacedSong[] = [];
  const first = placed[0]?.at ?? Infinity;
  if (music && first > 0.05) out.push({ id: null, name: music.name, file: music.file, duration: music.duration, loudness: music.loudness, ...(music.ending && { ending: music.ending }), volume: music.volume, from: 0, to: first });
  placed.forEach(({ at, part: { id, song } }, i) => {
    const file = song && sources.get(song.mediaId)?.file;
    if (song && file) out.push({ id, name: song.name, file, duration: song.duration, loudness: song.loudness, ...(song.ending && { ending: song.ending }), volume: song.volume, from: at, to: placed[i + 1]?.at ?? Infinity });
  });
  return out;
}

/** A kész videó [from, to) részének zenéi, a rész elejétől számolva. */
export const sliceSongs = <T extends SongWindow>(songs: readonly T[], from: number, to: number): T[] => songs
  .filter((s) => s.from < to && s.to > from)
  .map((s) => ({ ...s, from: Math.max(0, s.from - from), to: s.to - from }));
