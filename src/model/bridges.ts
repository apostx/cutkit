import { bridgeOf } from '../audio/pcm';
import { clipLength, gainOf, isMuted, speedOf } from './timeline';
import type { Clip } from './types';

/** Átnyúló hang: a [from, to) részben nem a látható darab hangja szól, hanem a szomszédjáé. */
export interface Bridge {
  /** Azé a darabé, amelyiknek a hangja átnyúlik. */
  clipId: string;
  kind: 'lead' | 'tail';
  /** Hányadik darab előtti vágásnál. */
  cut: number;
  from: number;
  to: number;
  sourceId: string;
  /** A felvételnek ez a pontja szól a `from` pillanatban. */
  start: number;
  speed: number;
  gain: number;
}

export const BRIDGE_LENGTHS = [0.3, 0.5, 1, 2];

export function placeBridges(clips: readonly Clip[]): Bridge[] {
  const out: Bridge[] = [];
  let cut = 0;
  clips.forEach((b, i) => {
    const a = clips[i - 1];
    if (a) {
      const shift = bridgeOf({ muted: isMuted(a), ...(a.tail && { tail: a.tail }), length: clipLength(a) }, { muted: isMuted(b), ...(b.lead && { lead: b.lead }), start: b.in, ...(b.speed && { speed: b.speed }), length: clipLength(b) });
      const common = (c: Clip) => ({ clipId: c.id, cut: i, sourceId: c.sourceId, speed: speedOf(c), gain: gainOf(c) });
      if (shift > 0) out.push({ ...common(b), kind: 'lead', from: cut - shift, to: cut, start: b.in - shift * speedOf(b) });
      if (shift < 0) out.push({ ...common(a), kind: 'tail', from: cut, to: cut - shift, start: a.out });
    }
    cut += clipLength(b);
  });
  return out;
}

/** Mennyi átnyúlás fér el ennél a vágásnál, másodpercben. */
export function bridgeRoom(clips: readonly Clip[], cut: number, durationOf: (sourceId: string) => number): { lead: number; tail: number } {
  const [a, b] = [clips[cut - 1], clips[cut]];
  if (!a || !b) return { lead: 0, tail: 0 };
  return {
    lead: isMuted(b) || b.freeze ? 0 : Math.min(b.in / speedOf(b), clipLength(a) / 2),
    tail: isMuted(a) || a.freeze ? 0 : Math.min((durationOf(a.sourceId) - a.out) / speedOf(a), clipLength(b) / 2),
  };
}

/** Beállítja vagy leveszi az átnyúlást egy vágásnál. */
export const setBridge = (clips: readonly Clip[], cut: number, kind: Bridge['kind'] | null, length = 0): Clip[] => clips.map((clip, i) => {
  if (i === cut) {
    const { lead: _, ...rest } = clip;
    return kind === 'lead' ? { ...rest, lead: length } : rest;
  }
  if (i === cut - 1) {
    const { tail: _, ...rest } = clip;
    return kind === 'tail' ? { ...rest, tail: length } : rest;
  }
  return clip;
});

/** Az úsztatás miatt mekkora a darab hangja egy pillanatban, 0–1. */
export function fadeAt(clip: Pick<Clip, 'in' | 'out' | 'speed' | 'fadeIn' | 'fadeOut'>, since: number): number {
  const left = clipLength(clip) - since;
  return Math.min(clip.fadeIn ? since / Math.min(clip.fadeIn, clipLength(clip)) : 1, clip.fadeOut ? left / Math.min(clip.fadeOut, clipLength(clip)) : 1, 1);
}
