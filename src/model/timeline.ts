import type { Clip, Segment } from './types';

/** Ennél rövidebb darab nem jöhet létre. */
export const MIN_CLIP = 0.1;
const EPS = 1e-6;

let counter = 0;
export const newId = () => `c${Date.now().toString(36)}${(counter++).toString(36)}`;

export const clipLength = (c: Pick<Clip, 'in' | 'out'>) => c.out - c.in;
export const totalDuration = (clips: readonly Clip[]) => clips.reduce((sum, c) => sum + clipLength(c), 0);

export function clipStart(clips: readonly Clip[], index: number): number {
  let start = 0;
  for (let i = 0; i < index; i++) start += clipLength(clips[i]);
  return start;
}

export interface Position {
  index: number;
  /** A darab kezdete az idősávon. */
  start: number;
  /** Az idősáv-pozíciónak megfelelő idő a forrásvideóban. */
  sourceTime: number;
}

/** Melyik darab van az adott időpontban? Határon a későbbi, a legvégén az utolsó. */
export function locate(clips: readonly Clip[], time: number): Position | null {
  if (clips.length === 0) return null;
  let start = 0;
  for (let i = 0; i < clips.length; i++) {
    const length = clipLength(clips[i]);
    const last = i === clips.length - 1;
    if (time < start + length - EPS || last) {
      const offset = Math.min(Math.max(time - start, 0), length);
      return { index: i, start, sourceTime: clips[i].in + offset };
    }
    start += length;
  }
  return null;
}

/** Vágható-e itt úgy, hogy mindkét fél elérje a minimális hosszt? */
export function canSplit(clips: readonly Clip[], time: number): boolean {
  const pos = locate(clips, time);
  if (!pos) return false;
  const c = clips[pos.index];
  return pos.sourceTime - c.in >= MIN_CLIP - EPS && c.out - pos.sourceTime >= MIN_CLIP - EPS;
}

export function split(clips: readonly Clip[], time: number): Clip[] {
  if (!canSplit(clips, time)) return [...clips];
  const { index, sourceTime } = locate(clips, time)!;
  const c = clips[index];
  return [
    ...clips.slice(0, index),
    { ...c, out: sourceTime },
    { ...c, id: newId(), in: sourceTime },
    ...clips.slice(index + 1),
  ];
}

export function trim(clips: readonly Clip[], index: number, edge: 'in' | 'out', value: number, sourceDuration: number): Clip[] {
  return clips.map((c, i) => {
    if (i !== index) return c;
    return edge === 'in'
      ? { ...c, in: Math.min(Math.max(value, 0), c.out - MIN_CLIP) }
      : { ...c, out: Math.max(Math.min(value, sourceDuration), c.in + MIN_CLIP) };
  });
}

export const remove = (clips: readonly Clip[], index: number) => clips.filter((_, i) => i !== index);

/** Kiveszi az idősáv megadott részeit; ami marad, összecsúszik. */
export function removeRanges(clips: readonly Clip[], ranges: readonly { from: number; to: number }[]): Clip[] {
  const out: Clip[] = [];
  let start = 0;
  for (const clip of clips) {
    const end = start + clipLength(clip);
    let at = start;
    let first = true;
    const keep = (to: number) => {
      if (to - at < MIN_CLIP) return;
      out.push({ ...clip, id: first ? clip.id : newId(), in: clip.in + at - start, out: clip.in + to - start });
      first = false;
    };
    for (const { from, to } of ranges) {
      if (to <= at || from >= end) continue;
      keep(Math.max(at, from));
      at = Math.min(end, to);
    }
    keep(end);
    start = end;
  }
  return out;
}

export function move(clips: readonly Clip[], index: number, delta: -1 | 1): Clip[] {
  const to = index + delta;
  if (to < 0 || to >= clips.length) return [...clips];
  const next = [...clips];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

/** Amelyik felvételből a legtöbb van: ehhez igazodik a kész videó mérete, formátuma és neve. */
export function mainSourceId(clips: readonly Segment[]): string {
  const lengths = new Map<string, number>();
  for (const c of clips) lengths.set(c.sourceId, (lengths.get(c.sourceId) ?? 0) + (c.fixed ? 1e-6 : 1) * clipLength(c));
  return [...lengths].reduce((best, next) => (next[1] > best[1] ? next : best))[0];
}

/** Új darab beszúrása: az outró mindig a végén marad. */
export function append(clips: readonly Clip[], added: readonly Clip[]): Clip[] {
  const end = clips.length > 0 && clips[clips.length - 1].fixed === 'outro' ? clips.length - 1 : clips.length;
  return [...clips.slice(0, end), ...added, ...clips.slice(end)];
}

/** Összeér-e a két darab a forrásban is, vagyis folytatódik-e köztük a felvétel? */
export const continues = (a: Segment, b: Segment) => a.sourceId === b.sourceId && Math.abs(a.out - b.in) < EPS;

/**
 * Az egymás után következő, a forrásban is összeérő darabokat egybeolvasztja.
 * Enélkül egy sima kettévágás is felesleges illesztést hagyna a kész videóban.
 */
export function toSegments(clips: readonly Segment[]): Segment[] {
  const out: Segment[] = [];
  for (const c of clips) {
    const prev = out[out.length - 1];
    if (prev && prev.muted === c.muted && continues(prev, c)) prev.out = c.out;
    else out.push({ sourceId: c.sourceId, in: c.in, out: c.out, muted: c.muted, ...(c.fixed && { fixed: c.fixed }) });
  }
  return out;
}
