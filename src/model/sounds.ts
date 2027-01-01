import { anchor, clipLength, locate, newId, totalDuration } from './timeline';
import type { Clip, Source } from './types';

/** Narráció, hangeffekt vagy egy szót takaró sípszó a videó hangja mellett. A jelenethez kötjük, mint a címeket. */
export interface SoundItem {
  id: string;
  kind: 'voice' | 'effect' | 'beep';
  name: string;
  sourceId: string;
  time: number;
  length: number;
  /** A hang a források között, és hogy hányadik másodpercétől szól. */
  mediaId: string;
  start: number;
  gain: number;
}

/** Mi legyen közben a videó hangjával. */
export const duckOf = ({ kind }: Pick<SoundItem, 'kind'>) => (kind === 'beep' ? 'mute' as const : kind === 'voice');

export interface PlacedSound {
  from: number;
  to: number;
  item: SoundItem;
}

export type SoundDraft = Pick<SoundItem, 'kind' | 'name' | 'length' | 'mediaId' | 'start' | 'gain'>;

export function soundAt(clips: readonly Clip[], time: number, draft: SoundDraft): SoundItem | null {
  const position = locate(clips, Math.min(time, Math.max(0, totalDuration(clips) - 0.1)));
  return position && { ...draft, id: newId(), sourceId: clips[position.index].sourceId, time: position.sourceTime };
}

export function placeSounds(sounds: readonly SoundItem[], clips: readonly Clip[]): PlacedSound[] {
  const total = clips.reduce((sum, c) => sum + clipLength(c), 0);
  return sounds.flatMap((item): PlacedSound[] => {
    const found = anchor(clips, item);
    return found && found.missed < item.length ? [{ from: found.at, to: Math.min(total, found.at + item.length), item }] : [];
  }).filter(({ from, to }) => to - from > 0.02).sort((a, b) => a.from - b.from);
}

/** Külön mikrofonnal felvett hang egy felvételhez: `offset` másodperccel később tart, mint a videó. */
export interface Dub {
  mediaId: string;
  offset: number;
  /** A felvétel egy másik második kamerája; `offset` másodperccel később tart, mint az. */
  camera?: { of: string; offset: number };
}

/** A felvételek azzal a hanggal, ami a videóban szól majd. */
export function withDubs(sources: Map<string, Source>, dubs: Readonly<Record<string, Dub>>): Map<string, Source> {
  const entries = Object.entries(dubs);
  if (entries.length === 0) return sources;
  const out = new Map(sources);
  for (const [id, { mediaId, offset }] of entries) {
    const [source, media] = [sources.get(id), sources.get(mediaId)];
    if (source && media) out.set(id, { ...source, hasAudio: true, dub: { file: media.file, url: media.url, offset } });
  }
  return out;
}
