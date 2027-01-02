import { anchor, clipLength, speedOf, locate, newId, totalDuration } from './timeline';
import type { Route } from '../map/draw';
import type { Clip } from './types';

/** Teljes képen (bevágókép), vagy kicsiben valamelyik sarokban (kép a képben). */
export type InsertPlace = 'full' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'free';

/** Saját hely: a közepe a kép méretének arányában, és a szélessége a kép szélességéhez mérve. */
export interface InsertSpot {
  x: number;
  y: number;
  size: number;
}

/** Videó vagy fotó a kép fölött, miközben az eredeti hang megy tovább. A jelenethez kötjük, mint a címeket. */
export interface Insert {
  id: string;
  sourceId: string;
  time: number;
  /** Ennyi ideig látszik a kész videóban. */
  length: number;
  /** A bevágott videó vagy fotó a források között. */
  mediaId: string;
  /** A bevágott videó innen indul. */
  start: number;
  place: InsertPlace;
  /** Csak a `free` helynél. */
  spot?: InsertSpot;
  /** A bevágott videó hangja is szóljon. */
  sound: boolean;
  /** A felvétellel egyszerre készült (kamera a képernyőfelvételhez): vágás és gyorsítás után is együtt megy vele. */
  linked?: true;
  /** Térképes útvonal: ebből készült a videója, hogy később módosítható legyen. */
  route?: Route;
}

export type InsertDraft = Pick<Insert, 'length' | 'start' | 'place' | 'spot' | 'sound'>;

export interface PlacedInsert {
  from: number;
  to: number;
  insert: Insert;
  /** Hozzákötött képnél darabonként egy; `start` és `speed` a darabhoz igazodik. */
  part?: string;
  speed?: number;
}

const SHORTEST = 0.2;

export function insertAt(clips: readonly Clip[], time: number, mediaId: string, draft: InsertDraft): Insert | null {
  const position = locate(clips, Math.min(time, Math.max(0, totalDuration(clips) - SHORTEST)));
  return position && { ...draft, id: newId(), sourceId: clips[position.index].sourceId, time: position.sourceTime, mediaId };
}

export function placeInserts(inserts: readonly Insert[], clips: readonly Clip[]): PlacedInsert[] {
  const total = clips.reduce((sum, c) => sum + clipLength(c), 0);
  const placed = inserts.flatMap((insert): PlacedInsert[] => {
    if (insert.linked) {
      let start = 0;
      return clips.flatMap((clip): PlacedInsert[] => {
        const [begin, speed] = [start, speedOf(clip)];
        start += clipLength(clip);
        const [from, to] = [Math.max(clip.in, insert.time), Math.min(clip.out, insert.time + insert.length)];
        if (clip.sourceId !== insert.sourceId || to <= from) return [];
        return [{
          from: begin + (from - clip.in) / speed, to: begin + (to - clip.in) / speed, insert: { ...insert, start: insert.start + from - insert.time },
          part: `${insert.id} ${clip.id}`, ...(speed !== 1 && { speed }),
        }];
      });
    }
    const found = anchor(clips, insert);
    return found && found.missed < insert.length ? [{ from: found.at, to: Math.min(total, found.at + insert.length), insert }] : [];
  }).sort((a, b) => a.from - b.from);
  // Egy helyen egyszerre egy kép lehet: az újabb leváltja az előzőt. Saját helyre több is tehető egyszerre.
  placed.forEach((item, i) => {
    if (item.insert.place === 'free') return;
    const next = placed.slice(i + 1).find((other) => other.insert.place === item.insert.place);
    if (next) item.to = Math.min(item.to, next.from);
  });
  return placed.filter((item) => item.to - item.from >= (item.part ? 0.02 : SHORTEST))
    // A teljes képes kerül alulra, a sarokban lévő fölé.
    .sort((a, b) => Number(a.insert.place !== 'full') - Number(b.insert.place !== 'full') || a.from - b.from);
}

/** A kész videó [from, to) részére eső elemek, a rész elejétől számolva. */
export const sliceRange = <T extends { from: number; to: number }>(placed: readonly T[], from: number, to: number): T[] => placed
  .filter((item) => Math.min(item.to, to) - Math.max(item.from, from) >= 0.05)
  .map((item) => ({ ...item, from: item.from - from, to: item.to - from }));

/** Az idősávhoz: a hozzákötött kép egymást követő darabjai egyben. */
export function joinParts(placed: readonly PlacedInsert[]): PlacedInsert[] {
  const out: PlacedInsert[] = [];
  for (const item of placed) {
    const last = out[out.length - 1];
    if (last && last.insert.id === item.insert.id && Math.abs(last.to - item.from) < 0.01) out[out.length - 1] = { ...last, to: item.to };
    else out.push(item);
  }
  return out;
}
