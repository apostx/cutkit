/** Mentés megadott méretre: mekkora felbontással és adatsebességgel fér bele. */
export interface Fit {
  width: number;
  height: number;
  /** A kép és a hang adatsebessége, bit/s. */
  bitrate: number;
  audio: number;
  /** Ekkora adatból már csúnya lesz. */
  poor: boolean;
}

export const LIMITS = [25, 100, 500] as const;

/** Ennyi jut a fájl kereteire és a kódoló pontatlanságára. */
const SPARE = 0.95;
/** Ennyi bit kell képpontonként, hogy egy kocka még szép legyen; gyorsabb képváltásnál arányosan kevesebb. */
const LEAST = 0.055;

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** `wanted` a korlát nélkül használt adatsebesség az eredeti méretben: ennél többnek nincs értelme. */
export function fitInto(megabytes: number, duration: number, source: { width: number; height: number }, frameRate: number, wanted: number, hasSound: boolean): Fit {
  const total = (megabytes * 8e6 * SPARE) / Math.max(1, duration);
  const audio = !hasSound ? 0 : Math.min(192_000, Math.max(48_000, Math.round(total * 0.15)));
  const room = Math.max(50_000, total - audio);
  const short = Math.min(source.width, source.height);
  const options = [short, ...[2160, 1440, 1080, 720, 480, 360].filter((s) => s < short)].map((s) => ({ width: even((source.width * s) / short), height: even((source.height * s) / short) }));
  const need = ({ width, height }: { width: number; height: number }) => width * height * LEAST * Math.min(frameRate, 60) ** 0.75 * 1.7;
  const size = options.find((o) => room >= Math.min(need(o), (wanted * o.width * o.height) / (source.width * source.height))) ?? options[options.length - 1];
  const share = (size.width * size.height) / (source.width * source.height);
  return { ...size, bitrate: Math.round(Math.min(room, Math.max(wanted * share, 300_000))), audio, poor: room < need(size) * 0.6 && room < wanted * share };
}

/** Nem fért bele: kisebbel újra. `ratio` a megengedett és a kapott méret aránya. Ha nagyon túllőtt, a kép is kisebb lesz, mert ott már a kódoló a határán van. */
export function tighten<T extends { width: number; height: number; bitrate: number }>(settings: T, ratio: number): T {
  const scale = ratio > 0.85 ? 1 : Math.max(0.4, Math.sqrt(ratio));
  return { ...settings, width: even(settings.width * scale), height: even(settings.height * scale), bitrate: Math.max(50_000, Math.round(settings.bitrate * (scale === 1 ? ratio * 0.94 : 0.94))) };
}
