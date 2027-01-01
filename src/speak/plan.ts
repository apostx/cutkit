import type { Range } from '../audio/silence';

/** Egy egyben elmondandó mondat, és hogy meddig tarthat. */
export interface Spoken extends Range {
  text: string;
  /** Ennyi idő van rá a következő mondatig, másodperc. */
  room: number;
}

/** Két mondat közt legalább ennyi szünet marad. */
const REST = 0.12;
/** Ennél gyorsabban már érthetetlen vagy kapkodó. */
export const FASTEST = 1.35;
/** Ennyi kiejtési jel megy el egy másodperc alatt, eredeti tempóban; 18 mondaton mérve. */
const PER_SECOND = 15.6;

/** A mondatok, és hogy mennyi idejük van: a következő kezdetéig ráérnek. */
export const withRoom = (sentences: readonly (Range & { text: string })[], total: number): Spoken[] =>
  sentences.map((s, i) => ({ ...s, room: Math.max(0.5, (sentences[i + 1]?.from ?? total) - s.from - REST) }));

/** Mennyivel kell gyorsítani, hogy beleférjen; lassítani sosem kell. */
export const speedFor = (phonemes: string, room: number): number => Math.min(FASTEST, Math.max(1, [...phonemes].length / PER_SECOND / room));

/** Hol kezdődjenek a kész mondatok: a helyükön, vagy ha az előző kilóg, rögtön utána. */
export function layOut(items: readonly { from: number; length: number }[]): number[] {
  let free = 0;
  return items.map(({ from, length }) => {
    const at = Math.max(from, free);
    free = at + length + REST;
    return at;
  });
}

/** A csend levágva az elejéről és a végéről, egy hajszálnyi ráhagyással. */
export function trimQuiet(sound: Float32Array, rate: number): Float32Array {
  const loud = (i: number) => Math.abs(sound[i]) > 0.008;
  let [from, to] = [0, sound.length];
  while (from < to && !loud(from)) from++;
  while (to > from && !loud(to - 1)) to--;
  const edge = Math.round(0.03 * rate);
  return sound.slice(Math.max(0, from - edge), Math.min(sound.length, to + 2 * edge));
}

/** A beszéd átlagos ereje legyen ekkora (dBFS, négyzetes átlag): sztereóban ez nagyjából −16 LUFS, ehhez igazodik a zene is. */
const LEVEL = -19;
/** Mennyivel kell erősíteni a mondatokat, hogy együtt a szokásos hangerőn szóljanak. */
export function levelGain(sounds: readonly Float32Array[]): number {
  let [sum, count] = [0, 0];
  for (const sound of sounds) {
    for (let i = 0; i + 480 <= sound.length; i += 480) {
      let energy = 0;
      for (let k = i; k < i + 480; k++) energy += sound[k] ** 2;
      if (energy / 480 < 1e-4) continue; // szünet
      sum += energy;
      count += 480;
    }
  }
  return count ? Math.min(6, 10 ** (LEVEL / 20) / Math.sqrt(sum / count)) : 1;
}

/** Hangfájl a teljes videó hosszában; 16 bites WAV, mert ezt minden program megnyitja. */
export function toTrack(parts: readonly { at: number; sound: Float32Array }[], total: number, rate: number): File {
  const count = Math.round(total * rate);
  const data = new Int16Array(count);
  for (const { at, sound } of parts) {
    const start = Math.round(at * rate);
    for (let i = 0; i < sound.length && start + i < count; i++) data[start + i] = Math.max(-32767, Math.min(32767, Math.round(sound[i] * 32767)));
  }
  const head = new DataView(new ArrayBuffer(44));
  const text = (offset: number, value: string) => [...value].forEach((c, i) => head.setUint8(offset + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  head.setUint32(4, 36 + data.byteLength, true);
  text(8, 'WAVEfmt ');
  head.setUint32(16, 16, true);
  head.setUint16(20, 1, true);
  head.setUint16(22, 1, true);
  head.setUint32(24, rate, true);
  head.setUint32(28, rate * 2, true);
  head.setUint16(32, 2, true);
  head.setUint16(34, 16, true);
  text(36, 'data');
  head.setUint32(40, data.byteLength, true);
  return new File([head.buffer, data], 'angol.wav', { type: 'audio/wav' });
}
