import { anchor, clipLength, locate, newId } from './timeline';
import type { Clip } from './types';

/** Jegyzet magadnak az idősávon; a kész videóban nem látszik. A jelenethez kötődik, mint a cím. */
export interface Note {
  id: string;
  sourceId: string;
  time: number;
  text: string;
}

export interface PlacedNote {
  at: number;
  note: Note;
}

export function noteAt(clips: readonly Clip[], time: number, text: string): Note | null {
  const position = locate(clips, time);
  return position && { id: newId(), sourceId: clips[position.index].sourceId, time: position.sourceTime, text };
}

/** Időrendben. Ha a jelenetét közben kivágták, a következő megmaradt résznél van; ha az egész felvétel eltűnt, az elején. */
export const placeNotes = (notes: readonly Note[], clips: readonly Clip[]): PlacedNote[] => {
  const total = clips.reduce((sum, c) => sum + clipLength(c), 0);
  return notes.map((note) => ({ at: Math.min(Math.max(0, total - 0.1), anchor(clips, note)?.at ?? 0), note })).sort((a, b) => a.at - b.at);
};
