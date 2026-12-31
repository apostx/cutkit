import { AudioSampleSink } from 'mediabunny';
import type { OpenMedia } from '../media/open';
import type { Segment } from '../model/types';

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
}

export const silence = (frames: number): Pcm => [new Float32Array(frames), new Float32Array(frames)];
export const soundDuration = (sound: PlacedSegment[]) => {
  const last = sound[sound.length - 1];
  return last ? last.outStart + last.end - last.start : 0;
};

/** A szakaszok egymás után rakva, pontosan ott vágva, ahol kérték. */
export function placeSound(segments: readonly Segment[]): PlacedSegment[] {
  let outStart = 0;
  return segments.map((s) => {
    const placed = { sourceId: s.sourceId, start: s.in, end: s.out, outStart, muted: s.muted, ...(s.fixed && { fixed: true }) };
    outStart += s.out - s.in;
    return placed;
  });
}

/** Csendek és bakik kereséséhez: az intró és az outró zenéje ne számítson bele. */
export const speechOnly = (segments: readonly Segment[]) => segments.map((s) => (s.fixed ? { ...s, muted: true } : s));

/** A hang [from, to) része, a nullától kezdve. */
export function sliceSound(sound: PlacedSegment[], from: number, to: number, outStart = 0): PlacedSegment[] {
  return sound.flatMap((s) => {
    const a = Math.max(from, s.outStart);
    const b = Math.min(to, s.outStart + s.end - s.start);
    if (b - a < 1e-4) return [];
    const start = s.start + a - s.outStart;
    return [{ ...s, start, end: start + b - a, outStart: outStart + a - from }];
  });
}

/** A szakaszok hangja egyetlen folyamatos sztereó jelként; a néma és hiányzó részeken csend. */
const FADE = 0.004;

export async function* renderPcm(
  segments: PlacedSegment[], media: Map<string, OpenMedia>, sampleRate: number,
): AsyncGenerator<Pcm, void, void> {
  let written = 0; // ennyi minta ment ki eddig
  for (const [index, segment] of segments.entries()) {
    // Ahol a hang megszakad, egy hajszálnyi átúsztatás kell, különben a vágás kattanna.
    const joins = (a?: PlacedSegment, b?: PlacedSegment) =>
      !!a && !!b && a.sourceId === b.sourceId && a.muted === b.muted && Math.abs(a.end - b.start) < 1e-3;
    const fade = Math.round(FADE * sampleRate);
    const fadeFrom = index > 0 && !joins(segments[index - 1], segment) ? Math.round(segment.outStart * sampleRate) : -Infinity;
    const target = Math.round((segment.outStart + segment.end - segment.start) * sampleRate);
    const fadeTo = index < segments.length - 1 && !joins(segment, segments[index + 1]) ? target : Infinity;
    const audio = media.get(segment.sourceId)!.audio;

    if (!segment.muted && audio) {
      const base = Math.round(segment.outStart * sampleRate);
      const channels = await audio.getNumberOfChannels();
      let carry: number[] | null = null; // az előző blokk utolsó mintái, az átmenethez
      for await (const sample of new AudioSampleSink(audio).samples(segment.start, segment.end)) {
        const { numberOfFrames: n, sampleRate: rate } = sample;
        const planes = Array.from({ length: channels }, (_, planeIndex) => {
          const plane = new Float32Array(n);
          sample.copyTo(plane, { planeIndex, format: 'f32-planar' });
          return plane;
        });
        const t0 = sample.timestamp - segment.start;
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
              const edge = Math.min(from + i - fadeFrom, fadeTo - 1 - from - i);
              out[ch][i] = (a + (b - a) * f) * (edge < fade ? edge / fade : 1);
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
