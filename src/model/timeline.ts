import type { Clip, Dissolve, Segment } from './types';

/** Ennél rövidebb darab nem jöhet létre. */
export const MIN_CLIP = 0.1;
const EPS = 1e-6;

let counter = 0;
export const newId = () => `c${Date.now().toString(36)}${(counter++).toString(36)}`;

/** Választható sebességek. */
export const SPEEDS = [0.25, 0.5, 1, 1.5, 2, 4, 8];
/** Eddig érthető a felgyorsított beszéd; e fölött, és lassítva is, néma a darab. */
const FASTEST_SOUND = 2;

export const speedOf = (c: { speed?: number }) => c.speed ?? 1;
export const gainOf = (c: { gain?: number }) => c.gain ?? 1;
export const isMuted = (c: Pick<Clip, 'muted' | 'speed'>) => c.muted || speedOf(c) > FASTEST_SOUND || speedOf(c) < 1;
/** A darab hossza a kész videóban. */
export const clipLength = (c: Pick<Clip, 'in' | 'out' | 'speed'>) => (c.out - c.in) / speedOf(c);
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
      return { index: i, start, sourceTime: clips[i].in + offset * speedOf(clips[i]) };
    }
    start += length;
  }
  return null;
}

/**
 * Hol van most az idősávon a felvétel egy pontja? Ha pont azt a részt kivágták, a következő megmaradt darab elején;
 * a `missed` mondja meg, a felvételben mennyivel későbbi ez.
 */
export function anchor(clips: readonly Clip[], point: { sourceId: string; time: number }): { at: number; missed: number } | null {
  let start = 0;
  let next: { at: number; missed: number } | null = null;
  for (const clip of clips) {
    if (clip.sourceId === point.sourceId && !clip.teaser) {
      if (point.time >= clip.in - 1e-3 && point.time < clip.out) return { at: start + Math.max(0, point.time - clip.in) / speedOf(clip), missed: 0 };
      const missed = clip.in - point.time;
      if (missed > 0 && (!next || missed < next.missed)) next = { at: start, missed };
    }
    start += clipLength(clip);
  }
  return next;
}

/** Vágható-e itt úgy, hogy mindkét fél elérje a minimális hosszt? */
export function canSplit(clips: readonly Clip[], time: number): boolean {
  const pos = locate(clips, time);
  if (!pos) return false;
  const c = clips[pos.index];
  const shortest = MIN_CLIP * speedOf(c) - EPS;
  return pos.sourceTime - c.in >= shortest && c.out - pos.sourceTime >= shortest;
}

/** Ami a darab elejéhez, illetve a végéhez tartozik, az kettévágás után csak annál a felénél marad. */
const withoutStart = ({ dissolve: _, lead: _l, fadeIn: _f, ...rest }: Clip): Clip => rest;
const withoutEnd = ({ tail: _, fadeOut: _f, ...rest }: Clip): Clip => rest;

export function split(clips: readonly Clip[], time: number): Clip[] {
  if (!canSplit(clips, time)) return [...clips];
  const { index, sourceTime } = locate(clips, time)!;
  const c = clips[index];
  return [
    ...clips.slice(0, index),
    { ...withoutEnd(c), out: sourceTime },
    { ...withoutStart(c), id: newId(), in: sourceTime },
    ...clips.slice(index + 1),
  ];
}

export function trim(clips: readonly Clip[], index: number, edge: 'in' | 'out', value: number, sourceDuration: number): Clip[] {
  return clips.map((c, i) => {
    if (i !== index) return c;
    const shortest = MIN_CLIP * speedOf(c);
    return edge === 'in'
      ? { ...c, in: Math.min(Math.max(value, 0), c.out - shortest) }
      : { ...c, out: Math.max(Math.min(value, sourceDuration), c.in + shortest) };
  });
}

/** Eddig a gyorsítás alig észrevehető: a beszéd természetes marad. */
const GENTLE = 1.25;
export const isGentle = (speed: number) => speed >= 1 && speed <= GENTLE;
export const GENTLE_SPEEDS = [1.05, 1.1, 1.15, 1.2];

/** Finom gyorsítás az egész videón. Amit külön állítottak be (lassítás, 4×), az intró és az álló kép marad, ahogy volt. */
export const gentlePace = (clips: readonly Clip[], speed: number): Clip[] => clips.map((clip) => {
  if (clip.fixed || clip.freeze || !isGentle(speedOf(clip)) || !canSpeed(clip, speed)) return clip;
  const { speed: _, ...rest } = clip;
  return speed === 1 ? rest : { ...rest, speed };
});

export const canSpeed = (clip: Clip, speed: number) => (clip.out - clip.in) / speed >= MIN_CLIP - EPS;

export function setSpeed(clips: readonly Clip[], index: number, speed: number): Clip[] {
  return clips.map((clip, i) => {
    if (i !== index) return clip;
    const { speed: _, ...rest } = clip;
    return speed === 1 ? rest : { ...rest, speed };
  });
}

/** Egy darab hangereje; `index` nélkül mindegyiké, az intró és az outró kivételével. */
export const setGain = (clips: readonly Clip[], index: number | null, gain: number): Clip[] => clips.map((clip, i) => {
  if (index === null ? clip.fixed : i !== index) return clip;
  const { gain: _, ...rest } = clip;
  return gain === 1 ? rest : { ...rest, gain };
});

/** Ennyi felvételt foglal el egy kimerevített kép: biztosan egyetlen kockán belül van. */
const INSTANT = 0.004;
export const FREEZE_LENGTHS = [1, 2, 3, 5];

/** A lejátszófejnél megállítja a képet: a darab kettéválik, és közéjük kerül az álló kocka. */
export function freeze(clips: readonly Clip[], time: number, length: number): Clip[] {
  const position = locate(clips, time);
  if (!position) return [...clips];
  const { index, sourceTime } = position;
  const clip = clips[index];
  const at = Math.min(sourceTime, clip.out - INSTANT);
  const { dissolve: _, gain: _g, ...rest } = clip;
  const still: Clip = { ...rest, id: newId(), in: at, out: at + INSTANT, speed: INSTANT / length, freeze: true, muted: true };
  const parts = canSplit(clips, time) ? split(clips, time) : [...clips];
  const after = canSplit(clips, time) ? index + 1 : time > clipStart(clips, index) + clipLength(clip) / 2 ? index + 1 : index;
  return [...parts.slice(0, after), still, ...parts.slice(after)];
}

/** Egy képből készült felvétel (pl. záróképernyő) ennyi ideig kitartva. */
export const stillClip = (sourceId: string, length: number): Clip => ({ id: newId(), sourceId, in: 0, out: INSTANT, speed: INSTANT / length, freeze: true, muted: true });

export const setFreeze = (clips: readonly Clip[], index: number, length: number): Clip[] =>
  clips.map((clip, i) => (i === index && clip.freeze ? { ...clip, speed: (clip.out - clip.in) / length } : clip));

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
      const own = to < end - EPS ? withoutEnd(clip) : clip;
      out.push({ ...(first && at === start ? own : { ...withoutStart(own), ...(first && own.dissolve && { dissolve: own.dissolve }) }), id: first ? clip.id : newId(), in: clip.in + (at - start) * speedOf(clip), out: clip.in + (to - start) * speedOf(clip) });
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

/** Az idősáv [from, to) része önálló darabokként. */
export const sliceClips = (clips: readonly Clip[], from: number, to: number): Clip[] => removeRanges(clips, [{ from: -1, to: from }, { from: to, to: totalDuration(clips) + 1 }]);

/**
 * Az idősáv felvágása a `bounds` pontoknál, és a részek más sorrendben. Ami a felvételben így is összeér, az egy darab marad.
 */
export function reorder(clips: readonly Clip[], bounds: readonly number[], order: readonly number[]): Clip[] {
  const edges = [0, ...bounds, totalDuration(clips)];
  const out: Clip[] = [];
  const used = new Set<string>();
  for (const part of order) {
    for (const clip of sliceClips(clips, edges[part], edges[part + 1])) {
      const last = out[out.length - 1];
      // Ugyanannak a darabnak két szomszédos része: nem kell köztük vágás.
      const body = (c: Clip) => JSON.stringify({ ...withoutStart(withoutEnd(c)), id: '', in: 0, out: 0 });
      if (last && !clip.dissolve && !clip.fixed && !last.tail && !last.fadeOut && !clip.lead && !clip.fadeIn && Math.abs(last.out - clip.in) < 1e-6 && body(last) === body(clip)) {
        Object.assign(last, { out: clip.out, ...(clip.tail && { tail: clip.tail }), ...(clip.fadeOut && { fadeOut: clip.fadeOut }) });
        continue;
      }
      out.push({ ...clip, id: used.has(clip.id) ? newId() : clip.id });
      used.add(clip.id);
    }
  }
  return out;
}

/** Egy rész másolata a videó legelejére. A korábbi ízelítő helyére kerül. */
export function addTeaser(clips: readonly Clip[], from: number, to: number, dissolve: Dissolve | null): Clip[] {
  const main = clips.filter((c) => !c.teaser);
  const teaser = sliceClips(clips, from, to).filter((c) => !c.teaser).map(({ dissolve: _, ...c }): Clip => ({ ...c, id: newId(), teaser: true }));
  if (teaser.length === 0 || main.length === 0) return [...clips];
  const { dissolve: _, ...first } = main[0];
  return [...teaser, { ...first, ...(dissolve && { dissolve }) }, ...main.slice(1)];
}

/** Egy darab máshová húzása; az intró az elején, az outró a végén marad. */
export function moveTo(clips: readonly Clip[], from: number, to: number): Clip[] {
  const first = clips.findIndex((c) => c.fixed !== 'intro');
  const last = clips.length - 1 - (clips[clips.length - 1]?.fixed === 'outro' ? 1 : 0);
  if (clips[from]?.fixed || first < 0) return [...clips];
  const next = clips.filter((_, i) => i !== from);
  next.splice(Math.min(Math.max(to, first), last), 0, clips[from]);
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

/** Összeér-e a két darab a forrásban is, vagyis ugyanúgy folytatódik-e köztük a felvétel? */
export const continues = (a: Segment, b: Segment) => a.sourceId === b.sourceId && Math.abs(a.out - b.in) < EPS && speedOf(a) === speedOf(b) && gainOf(a) === gainOf(b) && a.view === b.view && !a.fadeOut && !a.tail && !b.fadeIn && !b.lead;

/** Kameraváltás-e: a hang az előző darabból folytatódik. Átrendezés vagy további vágás után már nem az. */
const follows = (a: Segment, b: Segment) => b.follows === true || (!!b.follows && b.follows.sourceId === a.sourceId && Math.abs(b.follows.out - a.out) < 1e-3);

/**
 * Az egymás után következő, a forrásban is összeérő darabokat egybeolvasztja.
 * Enélkül egy sima kettévágás is felesleges illesztést hagyna a kész videóban.
 */
export function toSegments(clips: readonly Segment[]): Segment[] {
  const out: Segment[] = [];
  for (const c of clips) {
    const prev = out[out.length - 1];
    const muted = isMuted(c);
    if (prev && prev.muted === muted && !c.dissolve && continues(prev, c)) Object.assign(prev, { out: c.out, ...(c.tail && { tail: c.tail }), ...(c.fadeOut && { fadeOut: c.fadeOut }) });
    else out.push({ sourceId: c.sourceId, in: c.in, out: c.out, muted, ...(c.fixed && { fixed: c.fixed }), ...(c.speed && { speed: c.speed }), ...(c.gain !== undefined && { gain: c.gain }), ...(c.fadeIn && { fadeIn: c.fadeIn }), ...(c.fadeOut && { fadeOut: c.fadeOut }), ...(c.lead && { lead: c.lead }), ...(c.tail && { tail: c.tail }), ...(c.freeze && { freeze: c.freeze }), ...(c.view && { view: c.view }), ...(prev && follows(prev, c) && { follows: c.follows }), ...(c.dissolve && { dissolve: c.dissolve }) });
  }
  return out;
}

/** Több darab együtt máshová, a köztük lévő sorrenddel; az intró az elején, az outró a végén marad. */
export function moveMany(clips: readonly Clip[], ids: ReadonlySet<string>, where: 'first' | 'last' | -1 | 1): Clip[] {
  const chosen = clips.filter((c) => ids.has(c.id) && !c.fixed);
  if (chosen.length === 0) return [...clips];
  const rest = clips.filter((c) => !chosen.includes(c));
  const low = rest.findIndex((c) => c.fixed !== 'intro');
  const [from, to] = [low < 0 ? rest.length : low, rest.length - (rest[rest.length - 1]?.fixed === 'outro' ? 1 : 0)];
  /** Hány maradó darab van az első, illetve az utolsó kijelölt előtt. */
  const before = (clip: Clip) => clips.slice(0, clips.indexOf(clip)).filter((c) => rest.includes(c)).length;
  const at = where === 'first' ? from : where === 'last' ? to : where < 0 ? before(chosen[0]) - 1 : before(chosen[chosen.length - 1]) + 1;
  const place = Math.min(Math.max(at, from), to);
  return [...rest.slice(0, place), ...chosen, ...rest.slice(place)];
}

/** A darab másolata közvetlenül mögé. Az átmenete és az átnyúló hangja az eredetié marad. */
export const duplicate = (clips: readonly Clip[], index: number): Clip[] => [
  ...clips.slice(0, index + 1), { ...withoutStart(withoutEnd(clips[index])), ...pick(clips[index], 'fadeIn', 'fadeOut'), id: newId() }, ...clips.slice(index + 1),
];
const pick = <K extends keyof Clip>(clip: Clip, ...keys: K[]) => Object.fromEntries(keys.flatMap((key) => (clip[key] === undefined ? [] : [[key, clip[key]]]))) as Pick<Clip, K>;

/** A hang fel- és leúsztatása; `index` nélkül minden darabon, az intró és az outró kivételével. */
export const setFades = (clips: readonly Clip[], index: number | null, fadeIn: number, fadeOut: number): Clip[] => clips.map((clip, i) => {
  if (index === null ? clip.fixed : i !== index) return clip;
  const { fadeIn: _, fadeOut: _o, ...rest } = clip;
  return { ...rest, ...(fadeIn > 0 && { fadeIn }), ...(fadeOut > 0 && { fadeOut }) };
});
