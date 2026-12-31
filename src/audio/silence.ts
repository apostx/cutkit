import { LoudnessMeter, RATE } from './loudness';

export interface Range {
  from: number;
  to: number;
}

/** 20 ms-os felbontással keressük a szüneteket. */
export const STEP = 0.02;
export const silenceMeter = () => new LoudnessMeter(RATE * STEP);

/** A beszéd előtt és után ennyi marad meg, hogy ne legyen kapkodó, és szó se csonkuljon. */
const AFTER = 0.2;
const BEFORE = 0.15;
/** Ennél rövidebb zaj (kattanás) nem számít beszédnek két szünet között. */
const BLIP = 0.08;

/** Szint dB-ben, 100 ms-on átlagolva. */
const smoothLevels = (energies: readonly number[]) => energies.map((_, i) => {
  let sum = 0;
  let count = 0;
  for (let k = Math.max(0, i - 2); k <= Math.min(energies.length - 1, i + 2); k++) {
    sum += energies[k];
    count++;
  }
  return 10 * Math.log10(sum / count + 1e-10);
});

/** A beszéd és a háttér jellemző szintje. */
function extremes(levels: number[]) {
  const sorted = levels.sort((a, b) => a - b);
  const at = (part: number) => sorted[Math.floor(sorted.length * part)] ?? -100;
  return { speech: at(0.9), floor: at(0.05) };
}

/** Olyan közel van a zaj a beszédhez, hogy a kereséshez előbb érdemes kiszűrni? */
export function isNoisy(energies: readonly number[]): boolean {
  const { speech, floor } = extremes(smoothLevels(energies).filter((_, i) => energies[i] > 0));
  return speech > -65 && speech - floor < 20;
}

/** Szünetekkel tagolt, beszédszerű a hang? Az egyenletes zúgás, szél vagy zene nem az. */
export function seemsSpeech(energies: readonly number[]): boolean {
  const { speech, floor } = extremes(smoothLevels(energies));
  return speech >= -65 && speech - floor >= 9;
}

/**
 * A szünetek az idősávon, másodpercben. A küszöb a felvételhez igazodik: a háttérzaj és a beszéd
 * szintje között van, így zajos szobában is működik. Üres, ha nincs köztük elég különbség.
 * Az `audible` szerint néma részek (pl. elnémított bevágás) nem számítanak szünetnek.
 */
export function findSilences(energies: readonly number[], audible: (time: number) => boolean = () => true): Range[] {
  const counts = energies.map((_, i) => audible((i + 0.5) * STEP));
  const levels = smoothLevels(energies);
  const { speech, floor } = extremes(levels.filter((_, i) => counts[i]));
  if (speech < -65 || speech - floor < 9) return [];
  const threshold = Math.max(speech - 30, floor + 0.35 * Math.min(speech - floor, 30));

  const quiet: Range[] = [];
  const silent = (i: number) => i < levels.length && counts[i] && levels[i] < threshold;
  for (let i = 0; i < levels.length; i++) {
    if (!silent(i)) continue;
    const from = i;
    while (silent(i)) i++;
    const previous = quiet[quiet.length - 1];
    if (previous && (from * STEP) - previous.to < BLIP) previous.to = i * STEP;
    else quiet.push({ from: from * STEP, to: i * STEP });
  }
  return quiet;
}

/** A kivágandó részek: a legalább `shortest` hosszú szünetek, a széleken hagyott levegővel. */
export function silencesToCut(silences: readonly Range[], shortest: number, total: number): Range[] {
  return silences.flatMap(({ from, to }) => {
    if (to - from < shortest) return [];
    const cut = { from: from < STEP ? 0 : from + AFTER, to: to > total - 2 * STEP ? total : to - BEFORE };
    return cut.to - cut.from > 0.1 ? [cut] : [];
  });
}
