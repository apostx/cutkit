import { speedOf } from '../model/timeline';
import { TARGET_LUFS, integratedLoudness } from './loudness';
import { placedLength, type PlacedSegment } from './pcm';
import { layoutEnding, layoutPosition, type SongLayout } from './ending';
import { STEP, findSilences, seemsSpeech, type Range } from './silence';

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
  /** A szám vége a videó végére essen; `beats` az ütemei, hogy a vágás ritmusra menjen. */
  ending?: { beats: number[] };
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

/** A zene ettől eddig szól; a határokon egymásba úszik a következővel. */
export interface SongWindow {
  from: number;
  to: number;
}
/** Ennyi idő alatt vált át egyik zene a másikra. */
const CHANGE = 1.5;

export interface MusicPlan {
  /** Itt indul a zene a kész videóban; állandó intró után, nem alatta. */
  start: number;
  /** Innentől már biztosan nem szól. */
  end: number;
  /** A zene erősítése egy adott pillanatban. */
  gainAt(time: number): number;
  /** Ha a végéhez igazodik: melyik része mikor szól. */
  layout?: SongLayout;
}

export const toGain = (db: number) => 10 ** (db / 20);
const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** A zene hangerőgörbéje. Ugyanez szól a lejátszóban és kerül a kész videóba. */
export function planMusic(
  sound: readonly PlacedSegment[], speech: ReadonlyMap<string, Speech>, song: Song, volume: MusicVolume, leveled: boolean,
  /** Narrációk a kész videó idejében: alattuk is lehalkul. */
  narrated: readonly Range[] = [],
  window: SongWindow = { from: 0, to: Infinity },
): MusicPlan {
  /** Egyenletes hangerejű átmenet: az egyik épp annyit halkul, amennyit a másik hangosodik. */
  const turn = (x: number) => Math.sin(Math.min(1, Math.max(0, x)) * (Math.PI / 2));
  const inside = (time: number) => (window.from > 0 ? turn((time - window.from) / CHANGE) : 1) * turn((window.to + CHANGE - time) / CHANGE);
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
  const start = Math.max(own[0]?.from ?? Infinity, window.from);
  const finish = own[own.length - 1]?.to ?? 0;
  // Csak az igazodhat a videó végéhez, ami addig szól.
  const layout = song.ending && window.to >= finish - 0.05 && finish - start > 2
    ? layoutEnding(song.duration, song.ending.beats, finish - start, (time) => talk.some((t) => start + time > t.from + 0.3 && start + time < t.to - 0.3)) : undefined;
  return {
    start,
    end: window.to + CHANGE,
    ...(layout && { layout }),
    gainAt(time) {
      const place = find(own, time, 0);
      if (!place || time < place.from || time < window.from || time > window.to + CHANGE) return 0;
      const fade = smooth((time - place.from) / FADE_IN) * smooth((place.to - time) / (layout && place.to === finish ? 0.05 : Math.min(FADE_OUT, (place.to - place.from) / 2)));
      const near = find(talk, time, HOLD + UP);
      let quiet = 0;
      if (near && time > near.from - EARLY - DOWN) {
        quiet = time < near.to + HOLD ? smooth((time - near.from + EARLY + DOWN) / DOWN) : 1 - smooth((time - near.to - HOLD) / UP);
      }
      return fade * inside(time) * toGain(open + (under - open) * quiet);
    },
  };
}

export const crossOf = (duration: number) => Math.min(CROSS, duration / 4);
/** Ismétlődő zenénél a fájl melyik pontja szól. */
export const loopPosition = (song: Song, elapsed: number) => elapsed % (song.duration - crossOf(song.duration));
/** Ugyanez, akkor is, ha a zene a videó végéhez igazodik; null, amíg még nem szól. */
export const songPosition = (song: Song, elapsed: number, layout?: SongLayout) => (layout ? layoutPosition(layout, elapsed) : loopPosition(song, elapsed));
