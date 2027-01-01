import { openSong } from '../media/open';
import { Limiter } from './limiter';
import { renderPcm, type Pcm } from './pcm';

/** Egy hang a videó hangja mellett, például egy bevágott videóé. */
export interface SoundJob {
  file: File;
  /** A hangfájl innen szól. */
  start: number;
  from: number;
  to: number;
  gain: number;
  /** Közben a videó hangja lehalkul, hogy érteni lehessen. */
  duck?: boolean;
}

/** Ennyire halkul a videó hangja narráció alatt, és ennyi idő alatt. */
export const DUCKED = 0.22;
const RAMP = 0.35;
/** Ennyi mintánként számoljuk újra. */
const GRID = 480;

/** A videó hangjának erősítése a narrációk körül. */
export function duckAt(items: readonly Pick<SoundJob, 'from' | 'to' | 'duck'>[], time: number): number {
  let gain = 1;
  for (const { from, to, duck } of items) {
    if (!duck || time < from - RAMP || time > to + RAMP) continue;
    const near = Math.min(1, (time - from + RAMP) / RAMP, (to + RAMP - time) / RAMP);
    gain = Math.min(gain, 1 - (1 - DUCKED) * near);
  }
  return gain;
}

const FADE = 0.015;

/** A hangok bekeverve a helyükre. Hangosságkorlátozó nélkül, azt a hívó teszi a végére. */
export async function* mixSounds(voice: AsyncIterable<Pcm>, items: readonly SoundJob[], rate: number): AsyncGenerator<Pcm, void, void> {
  const waiting = [...items].filter((s) => s.to > 0).sort((a, b) => a.from - b.from);
  const playing: { at: number; end: number; begin: number; gain: number; blocks: AsyncGenerator<Pcm, void, void>; rest: Pcm; used: number; close(): void }[] = [];
  const ducking = items.some((s) => s.duck);
  let position = 0;
  try {
    for await (const block of voice) {
      const length = block[0].length;
      const out: Pcm = [block[0].slice(), block[1].slice()];
      if (ducking) {
        for (let i = 0; i < length;) {
          const cell = Math.floor((position + i) / GRID) * GRID;
          const count = Math.min(length - i, cell + GRID - position - i);
          const [a, b] = [duckAt(items, cell / rate), duckAt(items, (cell + GRID) / rate)];
          if (a < 1 || b < 1) {
            for (let k = i; k < i + count; k++) {
              const gain = a + ((b - a) * (position + k - cell)) / GRID;
              out[0][k] *= gain;
              out[1][k] *= gain;
            }
          }
          i += count;
        }
      }
      while (waiting.length && waiting[0].from * rate < position + length) {
        const item = waiting.shift()!;
        const { input, audio } = await openSong(item.file);
        const from = Math.max(0, item.from);
        const start = item.start + from - item.from;
        playing.push({
          begin: Math.round(from * rate), at: Math.round(from * rate), end: Math.round(item.to * rate), gain: item.gain,
          blocks: renderPcm([{ sourceId: 'x', start, end: start + item.to - from, outStart: 0, muted: false }], new Map([['x', { audio }]]), rate),
          rest: [new Float32Array(0), new Float32Array(0)], used: 0, close: () => input.dispose(),
        });
      }
      for (const sound of [...playing]) {
        const stop = Math.min(sound.end, position + length);
        while (sound.at < stop) {
          if (sound.used === sound.rest[0].length) {
            const next = await sound.blocks.next();
            if (next.done) break;
            sound.rest = next.value;
            sound.used = 0;
          }
          const count = Math.min(stop - sound.at, sound.rest[0].length - sound.used);
          for (let i = 0; i < count; i++) {
            const at = sound.at + i;
            const edge = Math.min(1, (at - sound.begin) / (FADE * rate), (sound.end - at) / (FADE * rate));
            out[0][at - position] += sound.rest[0][sound.used + i] * sound.gain * edge;
            out[1][at - position] += sound.rest[1][sound.used + i] * sound.gain * edge;
          }
          sound.at += count;
          sound.used += count;
        }
        if (sound.at >= sound.end) {
          await sound.blocks.return();
          sound.close();
          playing.splice(playing.indexOf(sound), 1);
        }
      }
      position += length;
      yield out;
    }
  } finally {
    for (const sound of playing) {
      await sound.blocks.return();
      sound.close();
    }
  }
}

/** Ugyanaz a hang, túlvezérlés nélkül. */
export async function* limited(input: AsyncIterable<Pcm>): AsyncGenerator<Pcm, void, void> {
  const limiter = new Limiter(10 ** (-1.5 / 20), 240, 1 / 3800);
  for await (const block of input) {
    const ready = limiter.push(block);
    if (ready[0].length > 0) yield ready;
  }
  const last = limiter.flush();
  if (last[0].length > 0) yield last;
}
