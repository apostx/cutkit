import { AudioSampleSink } from 'mediabunny';
import type { OpenMedia } from '../media/open';
import { clipLength, speedOf } from '../model/timeline';
import type { Segment } from '../model/types';
import type { View } from '../model/view';
import { stretch } from './stretch';

/** Sztereó hangdarab: bal és jobb csatorna, egyforma hosszú. */
export type Pcm = [left: Float32Array<ArrayBuffer>, right: Float32Array<ArrayBuffer>];

/**
 * Hangfeldolgozó lépés. A `push` annyit ad vissza, amennyi már kész, a `flush` a maradékot;
 * összesen pontosan annyi minta jön ki, amennyi bement, elcsúszás nélkül.
 */
export interface Stage {
  push(block: Pcm): Pcm;
  flush(): Pcm;
}

/** Egy szakasz a kész videó idejében: a forrás [start, end) része az outStart ponttól szól. */
export interface PlacedSegment {
  sourceId: string;
  start: number;
  end: number;
  outStart: number;
  muted: boolean;
  /** Intró vagy outró: hangerőben igazodik, de a zajszűrés nem nyúl hozzá. */
  fixed?: boolean;
  /** Hányszoros sebességgel szól. */
  speed?: number;
  /** A hang ereje az eredetihez mérve. */
  gain?: number;
  /** Kimerevített kép: egyetlen kocka, végig. */
  freeze?: true;
  /** A kép igazítása; a hangot nem érinti. */
  view?: View;
  /** Kameraváltás: a hang az előzőből megszakítás nélkül folytatódik, `slip` másodperccel a kép előtt. */
  follows?: true;
  slip?: number;
  /** Ennyi ideig erősödik fel az elején, és halkul el a végén, másodpercben. Alapból egy hajszálnyi, kattanás ellen. */
  fadeIn?: number;
  fadeOut?: number;
}

/** Ennyi ideig tart a kész videóban. */
export const placedLength = (s: PlacedSegment) => (s.end - s.start) / speedOf(s);
/** A kész videó egy pontjához tartozó idő a felvételben. */
export const sourceTimeAt = (s: PlacedSegment, outTime: number) => s.start + (outTime - s.outStart) * speedOf(s);

export const silence = (frames: number): Pcm => [new Float32Array(frames), new Float32Array(frames)];
export const soundDuration = (sound: PlacedSegment[]) => {
  const last = sound[sound.length - 1];
  return last ? last.outStart + placedLength(last) : 0;
};

/** A szakaszok egymás után rakva, pontosan ott vágva, ahol kérték. */
export function placeSound(segments: readonly Segment[]): PlacedSegment[] {
  let outStart = 0;
  const half = (a?: Segment, b?: Segment) => (a && b?.dissolve ? Math.min(b.dissolve.length, clipLength(a), clipLength(b)) / 2 : 0);
  return segments.map((s, i) => {
    const [fadeIn, fadeOut] = [half(segments[i - 1], s), half(s, segments[i + 1])];
    const placed = { sourceId: s.sourceId, start: s.in, end: s.out, outStart, muted: s.muted, ...(s.fixed && { fixed: true }), ...(s.speed && { speed: s.speed }), ...(s.gain !== undefined && { gain: s.gain }), ...(s.freeze && { freeze: s.freeze }), ...(s.view && { view: s.view }), ...(s.follows && { follows: s.follows }), ...(s.slip && { slip: s.slip }), ...(fadeIn && { fadeIn }), ...(fadeOut && { fadeOut }) };
    outStart += clipLength(s);
    return placed;
  });
}

/** Csendek és bakik kereséséhez: az intró és az outró zenéje, meg a szándékosan felgyorsított részek ne számítsanak bele. */
export const speechOnly = (segments: readonly Segment[]) => segments.map((s) => (s.fixed || s.speed ? { ...s, muted: true } : s));

/** A hang [from, to) része, a nullától kezdve. */
export function sliceSound(sound: PlacedSegment[], from: number, to: number, outStart = 0): PlacedSegment[] {
  return sound.flatMap((s) => {
    const a = Math.max(from, s.outStart);
    const b = Math.min(to, s.outStart + placedLength(s));
    if (b - a < 1e-4) return [];
    const { fadeIn, fadeOut, ...rest } = s;
    const end = s.outStart + placedLength(s);
    return [{ ...rest, ...(fadeIn && a === s.outStart && { fadeIn }), ...(fadeOut && b === end && { fadeOut }), start: sourceTimeAt(s, a), end: sourceTimeAt(s, b), outStart: outStart + a - from }];
  });
}

/** A szakaszok hangja egyetlen folyamatos sztereó jelként; a néma és hiányzó részeken csend. */
const FADE = 0.004;

export async function* renderPcm(
  placed: PlacedSegment[], media: Map<string, Pick<OpenMedia, 'audio' | 'shift'>>, sampleRate: number,
): AsyncGenerator<Pcm, void, void> {
  const segments = placed.map((s) => (s.slip ? { ...s, start: s.start + s.slip, end: s.end + s.slip } : s));
  let written = 0; // ennyi minta ment ki eddig
  for (const [index, segment] of segments.entries()) {
    // Ahol a hang megszakad, egy hajszálnyi átúsztatás kell, különben a vágás kattanna.
    const joins = (a?: PlacedSegment, b?: PlacedSegment) =>
      !!a && !!b && a.muted === b.muted && a.speed === b.speed && a.gain === b.gain && !b.fadeIn && (!!b.follows || (a.sourceId === b.sourceId && Math.abs(a.end - b.start) < 1e-3));
    const fade = Math.round(FADE * sampleRate);
    const fadeFrom = index > 0 && !joins(segments[index - 1], segment) ? Math.round(segment.outStart * sampleRate) : -Infinity;
    const target = Math.round((segment.outStart + placedLength(segment)) * sampleRate);
    const fadeTo = index < segments.length - 1 && !joins(segment, segments[index + 1]) ? target : Infinity;
    const { audio, shift = 0 } = media.get(segment.sourceId)!;
    const [slowIn, slowOut] = [(segment.fadeIn ?? 0) * sampleRate, (segment.fadeOut ?? 0) * sampleRate];
    const volume = (frame: number) => {
      const [since, left] = [frame - fadeFrom, fadeTo - 1 - frame];
      const edge = Math.min(since, left);
      const gain = (edge < fade ? edge / fade : 1) * (segment.gain ?? 1);
      return gain * (since < slowIn ? since / slowIn : 1) * (left < slowOut ? left / slowOut : 1);
    };

    if (!segment.muted && audio && segment.speed) {
      const { speed, gain: _, ...original } = segment;
      for await (const block of stretch(renderPcm([{ ...original, outStart: 0 }], media, sampleRate), speed, sampleRate, target - written)) {
        for (const channel of block) for (let i = 0; i < channel.length; i++) channel[i] *= volume(written + i);
        written += block[0].length;
        yield block;
      }
    } else if (!segment.muted && audio) {
      const base = Math.round(segment.outStart * sampleRate);
      const channels = await audio.getNumberOfChannels();
      let carry: number[] | null = null; // az előző blokk utolsó mintái, az átmenethez
      for await (const sample of new AudioSampleSink(audio).samples(segment.start + shift, segment.end + shift)) {
        const { numberOfFrames: n, sampleRate: rate } = sample;
        const planes = Array.from({ length: channels }, (_, planeIndex) => {
          const plane = new Float32Array(n);
          sample.copyTo(plane, { planeIndex, format: 'f32-planar' });
          return plane;
        });
        const t0 = sample.timestamp - shift - segment.start;
        sample.close();

        // Mely kimeneti minták esnek ebbe a blokkba?
        const from = Math.max(written, base + Math.ceil(t0 * sampleRate - 1e-3));
        const to = Math.min(target, base + Math.ceil((t0 + n / rate) * sampleRate - 1e-3));
        while (written < Math.min(from, target)) {
          const count = Math.min(from - written, target - written, sampleRate);
          written += count;
          yield silence(count);
        }
        const count = to - from;
        if (count > 0) {
          const out = silence(count);
          for (let ch = 0; ch < 2; ch++) {
            const plane = planes[Math.min(ch, channels - 1)];
            const before = carry?.[Math.min(ch, channels - 1)] ?? plane[0];
            for (let i = 0; i < count; i++) {
              const x = ((from + i - base) / sampleRate - t0) * rate;
              const k = Math.floor(x + 1e-6);
              const f = Math.max(0, x - k);
              const a = k < 0 ? before : plane[Math.min(k, n - 1)];
              const b = plane[Math.min(Math.max(k + 1, 0), n - 1)];
              out[ch][i] = (a + (b - a) * f) * volume(from + i);
            }
          }
          written += count;
          yield out;
        }
        carry = planes.map((p) => p[n - 1]);
      }
    }

    while (written < target) {
      const count = Math.min(target - written, sampleRate);
      written += count;
      yield silence(count);
    }
  }
}
