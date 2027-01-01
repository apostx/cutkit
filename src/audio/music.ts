import type { OpenMedia } from '../media/open';
import { speedOf } from '../model/timeline';
import { BeatTracker } from './beats';
import { Limiter } from './limiter';
import { LoudnessMeter, RATE, TARGET_LUFS, integratedLoudness } from './loudness';
import { placedLength, renderPcm, silence, type Pcm, type PlacedSegment } from './pcm';
import { STEP, findSilences, seemsSpeech, silenceMeter, type Range } from './silence';

/** Hangerőfokozatok: LU a beszédhez képest, illetve LUFS, ha a videóban nincs beszéd. */
const VOLUMES = {
  // A W3C ajánlása (WCAG 1.4.7): a háttér legalább 20 dB-lel legyen a beszéd alatt.
  soft: { under: -26, open: -17, alone: -20 },
  medium: { under: -20, open: -11, alone: -16 },
  loud: { under: -14, open: -5, alone: -14 },
};
export type MusicVolume = keyof typeof VOLUMES;

export interface Song {
  duration: number;
  /** Átlagos hangerő, LUFS. */
  loudness: number;
}

/** Hol beszélnek egy felvételben, annak saját idejében, és milyen hangosan. */
export interface Speech {
  ranges: Range[];
  loudness: number;
}

/** A narráció felvételkor erre a hangerőre áll be. */
export const NARRATION_LUFS = -16;

/** Ennyi idő alatt halkul le a zene, és ennyivel a mondat kezdete előtt éri el a halk szintet. */
const DOWN = 0.4;
const EARLY = 0.05;
/** Beszéd után ennyit vár, majd ennyi idő alatt hangosodik vissza. */
const HOLD = 0.3;
const UP = 1.2;
/** Ennél rövidebb szünetben halk marad, különben hullámzana. */
const GAP = 2.2;
const FADE_IN = 0.3;
const FADE_OUT = 2.5;
/** Ismétléskor ennyi ideig szól egyszerre a zene vége és eleje. */
const CROSS = 2;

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

export function speechFrom(energies: readonly number[]): Speech {
  const hops = Array.from({ length: Math.floor(energies.length / 5) }, (_, i) => energies.slice(i * 5, i * 5 + 5).reduce((a, b) => a + b, 0) / 5);
  const loudness = integratedLoudness(hops);
  if (!seemsSpeech(energies)) return { ranges: [], loudness };
  const ranges: Range[] = [];
  let at = 0;
  for (const { from, to } of [...findSilences(energies), { from: energies.length * STEP, to: Infinity }]) {
    if (from - at > 0.1) ranges.push({ from: at, to: from });
    at = to;
  }
  return { ranges, loudness };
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

export interface MusicPlan {
  /** Itt indul a zene a kész videóban; állandó intró után, nem alatta. */
  start: number;
  /** A zene erősítése egy adott pillanatban. */
  gainAt(time: number): number;
}

const toGain = (db: number) => 10 ** (db / 20);
const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** A zene hangerőgörbéje. Ugyanez szól a lejátszóban és kerül a kész videóba. */
export function planMusic(
  sound: readonly PlacedSegment[], speech: ReadonlyMap<string, Speech>, song: Song, volume: MusicVolume, leveled: boolean,
  /** Narrációk a kész videó idejében: alattuk is lehalkul. */
  narrated: readonly Range[] = [],
): MusicPlan {
  const spoken: Range[] = narrated.map(({ from, to }) => ({ from, to }));
  const own: Range[] = [];
  let energy = 0;
  let weight = 0;
  for (const s of sound) {
    const end = s.outStart + placedLength(s);
    if (s.fixed) continue;
    const previous = own[own.length - 1];
    if (previous && Math.abs(previous.to - s.outStart) < 1e-3) previous.to = end;
    else own.push({ from: s.outStart, to: end });

    const heard = speech.get(s.sourceId);
    if (s.muted || !heard?.ranges.length) continue;
    const place = (time: number) => s.outStart + (time - s.start) / speedOf(s);
    let heardHere = false;
    for (const { from, to } of heard.ranges) {
      const a = place(Math.max(from, s.start));
      const b = place(Math.min(to, s.end));
      if (b <= a) continue;
      heardHere = true;
      spoken.push({ from: a, to: b });
    }
    if (!heardHere) continue;
    energy += 10 ** (heard.loudness / 10) * (end - s.outStart);
    weight += end - s.outStart;
  }

  const talk: Range[] = [];
  for (const range of spoken.sort((a, b) => a.from - b.from)) {
    const last = talk[talk.length - 1];
    if (last && range.from - last.to < GAP) last.to = Math.max(last.to, range.to);
    else talk.push(range);
  }

  const level = VOLUMES[volume];
  const voice = leveled ? TARGET_LUFS : weight > 0 ? 10 * Math.log10(energy / weight) : NARRATION_LUFS;
  const loudness = talk.length ? { under: voice + level.under, open: voice + level.open } : { under: level.alone, open: level.alone };
  const [under, open] = [loudness.under - song.loudness, loudness.open - song.loudness];

  /** Az első olyan szakasz, ami az adott időnél még számít. */
  const find = (ranges: Range[], time: number, tail: number): Range | undefined => {
    let low = 0;
    let high = ranges.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (ranges[middle].to + tail > time) high = middle;
      else low = middle + 1;
    }
    return ranges[low];
  };
  return {
    start: own[0]?.from ?? Infinity,
    gainAt(time) {
      const place = find(own, time, 0);
      if (!place || time < place.from) return 0;
      const fade = smooth((time - place.from) / FADE_IN) * smooth((place.to - time) / Math.min(FADE_OUT, (place.to - place.from) / 2));
      const near = find(talk, time, HOLD + UP);
      let quiet = 0;
      if (near && time > near.from - EARLY - DOWN) {
        quiet = time < near.to + HOLD ? smooth((time - near.from + EARLY + DOWN) / DOWN) : 1 - smooth((time - near.to - HOLD) / UP);
      }
      return fade * toGain(open + (under - open) * quiet);
    },
  };
}

const crossOf = (duration: number) => Math.min(CROSS, duration / 4);
/** Ismétlődő zenénél a fájl melyik pontja szól. */
export const songPosition = (song: Song, elapsed: number) => elapsed % (song.duration - crossOf(song.duration));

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

