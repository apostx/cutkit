import { mainSourceId } from './timeline';
import type { Segment, Source } from './types';

/** A kész videó kerete: `auto` = ahogy felvették, `wide` = fekvő, 16:9; és mi legyen a más alakú képek szélén. */
export interface Frame {
  shape: 'auto' | 'wide';
  edges: 'black' | 'blur';
}

export const PLAIN_FRAME: Frame = { shape: 'auto', edges: 'black' };
const WIDE = 16 / 9;
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Álló vagy négyzetes-e a fő felvétel, vagyis van-e értelme fekvő keretnek. */
export const canWiden = ({ width, height }: { width: number; height: number }) => width / height < WIDE - 0.02;

/** A kész videó mérete. Fekvő keretnél a rövidebb oldal marad, így a kép nem veszít a részletességéből többet, mint muszáj. */
export function frameSize(source: { width: number; height: number }, { shape }: Frame): { width: number; height: number } {
  if (shape === 'auto' || !canWiden(source)) return { width: source.width, height: source.height };
  const short = Math.min(source.width, source.height);
  return { width: even(short * WIDE), height: even(short) };
}

/** Lesznek-e valahol sávok a kép mellett. */
export function hasOddClip(clips: readonly Segment[], sources: ReadonlyMap<string, Source>, frame: Frame): boolean {
  if (clips.length === 0) return false;
  const main = sources.get(mainSourceId(clips));
  if (!main) return false;
  const size = frameSize(main, frame);
  return clips.some((c) => {
    const s = sources.get(c.sourceId);
    return !!s && Math.abs(s.width / s.height / (size.width / size.height) - 1) > 0.01;
  });
}
