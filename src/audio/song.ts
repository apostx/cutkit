import type { OpenMedia } from '../media/open';
import { BeatTracker } from './beats';
import type { SongLayout } from './ending';
import { Limiter } from './limiter';
import { LoudnessMeter, RATE, integratedLoudness } from './loudness';
import { crossOf, speechFrom, toGain, type MusicPlan, type Song, type Speech } from './music';
import { silence, type Pcm, type PlacedSegment } from './pcm';
import { renderPcm } from './render';
import { silenceMeter } from './silence';

const audioOf = async (audio: NonNullable<OpenMedia['audio']>, sourceId: string, shift = 0) => {
  if (!(await audio.canDecode())) throw new Error('Ezt a hangot ez a böngésző nem tudja feldolgozni.');
  const duration = (await audio.computeDuration()) - shift;
  const whole: PlacedSegment = { sourceId, start: 0, end: duration, outStart: 0, muted: false };
  return { duration, blocks: (rate: number) => renderPcm([whole], new Map([[sourceId, { audio, shift }]]), rate) };
};

export async function measureSong(audio: NonNullable<OpenMedia['audio']>): Promise<Song> {
  const { duration, blocks } = await audioOf(audio, 'zene');
  if (!(duration > 0.5)) throw new Error('Ez a hangfájl túl rövid.');
  const meter = new LoudnessMeter();
  for await (const block of blocks(RATE)) meter.add(block);
  const loudness = integratedLoudness(meter.energies);
  if (!Number.isFinite(loudness)) throw new Error('Ebben a fájlban csak csend van.');
  return { duration, loudness };
}

/** A zene ütemei; üres, ha nincs egyenletes ritmusa. */
export async function measureBeats(audio: NonNullable<OpenMedia['audio']>): Promise<number[]> {
  const tracker = new BeatTracker();
  const { blocks } = await audioOf(audio, 'zene');
  for await (const block of blocks(RATE)) tracker.add(block);
  return tracker.finish().beats;
}

/** Egy felvétel végighallgatása: mikor beszélnek benne. */
export async function measureSpeech({ audio, shift }: Pick<OpenMedia, 'audio' | 'shift'>, onProgress?: (ratio: number) => void, signal?: AbortSignal): Promise<Speech> {
  if (!audio) return { ranges: [], loudness: -Infinity };
  const { duration, blocks } = await audioOf(audio, 'beszéd', shift);
  const meter = silenceMeter();
  let position = 0;
  for await (const block of blocks(RATE)) {
    signal?.throwIfAborted();
    meter.add(block);
    position += block[0].length / RATE;
    onProgress?.(Math.min(1, position / duration));
  }
  return speechFrom(meter.energies);
}

/** A zene végtelenítve: a vége és az eleje egymásba úszik. */
export async function* loopSong(audio: NonNullable<OpenMedia['audio']>, rate: number): AsyncGenerator<Pcm, void, void> {
  const { duration, blocks } = await audioOf(audio, 'zene');
  const total = Math.round(duration * rate);
  const cross = Math.round(crossOf(duration) * rate);
  let tail: Pcm | null = null;
  for (;;) {
    const next = silence(cross);
    let at = 0;
    for await (const block of blocks(rate)) {
      const length = block[0].length;
      const keep = Math.max(0, Math.min(length, total - cross - at));
      for (let ch = 0; ch < 2; ch++) {
        if (tail) {
          for (let i = 0; i < length && at + i < cross; i++) {
            const angle = ((at + i + 0.5) / cross) * (Math.PI / 2);
            block[ch][i] = block[ch][i] * Math.sin(angle) + tail[ch][at + i] * Math.cos(angle);
          }
        }
        next[ch].set(block[ch].subarray(keep), Math.max(0, at + keep - (total - cross)));
      }
      if (keep > 0) yield [block[0].slice(0, keep), block[1].slice(0, keep)];
      at += length;
    }
    tail = next;
  }
}

/** A szám megadott részei egymás után, rövid átúsztatással; utána csend. */
export async function* arrangeSong(audio: NonNullable<OpenMedia['audio']>, { pieces, cross }: SongLayout, rate: number): AsyncGenerator<Pcm, void, void> {
  const { duration } = await audioOf(audio, 'zene');
  const media = new Map([['zene', { audio }]]);
  const over = Math.round(cross * rate);
  const first = Math.round(pieces[0].at * rate);
  if (first > 0) yield silence(first);
  let tail: Pcm | null = null;
  for (const [n, { from, to }] of pieces.entries()) {
    const more = n < pieces.length - 1;
    // A rész vége után még szól egy kicsit, hogy legyen miből átúszni.
    const keep = Math.round((to - from) * rate);
    const end = more ? Math.min(duration, to + cross) : to;
    const next: Pcm = silence(over);
    let at = 0;
    for await (const block of renderPcm([{ sourceId: 'zene', start: from, end, outStart: 0, muted: false }], media, rate)) {
      const length = block[0].length;
      const own = Math.max(0, Math.min(length, keep - at));
      for (let ch = 0; ch < 2; ch++) {
        if (tail) for (let i = 0; i < length && at + i < over; i++) {
          const angle = ((at + i + 0.5) / over) * (Math.PI / 2);
          block[ch][i] = block[ch][i] * Math.sin(angle) + tail[ch][at + i] * Math.cos(angle);
        }
        const rest = block[ch].subarray(own, Math.max(own, Math.min(length, own + over - Math.max(0, at + own - keep))));
        const place = Math.max(0, at + own - keep);
        if (place < over) next[ch].set(rest.subarray(0, over - place), place);
      }
      if (own > 0) yield [block[0].slice(0, own), block[1].slice(0, own)];
      at += length;
    }
    tail = more ? next : null;
  }
  for (;;) yield silence(rate);
}

/** Ennyi mintánként számoljuk újra a hangerőt, közte egyenletesen halad. */
const GRID = 480;

/** A beszéd és a zene egybekeverve, túlvezérlés nélkül. */
export async function* mixMusic(voice: AsyncIterable<Pcm>, song: AsyncGenerator<Pcm, void, void>, plan: MusicPlan, rate: number): AsyncGenerator<Pcm, void, void> {
  const start = Math.round(plan.start * rate);
  let rest = silence(0);
  let used = 0;
  let position = 0;
  const limiter = new Limiter(toGain(-1.5), 240, 1 / 3800);
  try {
    for await (const block of voice) {
      const length = block[0].length;
      const out: Pcm = [block[0].slice(), block[1].slice()];
      for (let i = Math.max(0, start - position); i < length;) {
        if ((position + i) / rate > plan.end) break;
        if (used === rest[0].length) {
          const next = await song.next();
          if (next.done) break;
          rest = next.value;
          used = 0;
        }
        const at = position + i;
        const cell = Math.floor(at / GRID);
        const count = Math.min(length - i, rest[0].length - used, (cell + 1) * GRID - at);
        const a = plan.gainAt((cell * GRID) / rate);
        const b = plan.gainAt(((cell + 1) * GRID) / rate);
        for (let k = 0; k < count; k++) {
          const gain = a + ((b - a) * (at + k - cell * GRID)) / GRID;
          out[0][i + k] += rest[0][used + k] * gain;
          out[1][i + k] += rest[1][used + k] * gain;
        }
        i += count;
        used += count;
      }
      position += length;
      const ready = limiter.push(out);
      if (ready[0].length > 0) yield ready;
    }
    const last = limiter.flush();
    if (last[0].length > 0) yield last;
  } finally {
    await song.return();
  }
}

