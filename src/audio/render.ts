import { AudioSampleSink } from 'mediabunny';
import type { OpenMedia } from '../media/open';
import { placedLength, silence, type Pcm, type PlacedSegment } from './pcm';
import { stretch } from './stretch';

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
      !!a && !!b && a.muted === b.muted && a.speed === b.speed && a.gain === b.gain && !a.fadeOut && !b.fadeIn && (!!b.follows || (a.sourceId === b.sourceId && Math.abs(a.end - b.start) < 1e-3));
    const fade = Math.round(FADE * sampleRate);
    const fadeFrom = segment.fadeIn || (index > 0 && !joins(segments[index - 1], segment)) ? Math.round(segment.outStart * sampleRate) : -Infinity;
    const target = Math.round((segment.outStart + placedLength(segment)) * sampleRate);
    const fadeTo = segment.fadeOut || (index < segments.length - 1 && !joins(segment, segments[index + 1])) ? target : Infinity;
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
