import { fold } from './retakes';
import type { PlacedWord } from './transcript';

/** Hol hangzik el a keresett szöveg: találatonként a szavak kulcsai. Ékezet és kisbetű nem számít, a szó eleje is elég. */
export function findText(placed: readonly PlacedWord[], query: string): string[][] {
  const wanted = query.trim().split(/\s+/).map(fold).filter(Boolean);
  if (wanted.length === 0) return [];
  const words = placed.map(({ word }) => fold(word.text));
  const out: string[][] = [];
  for (let i = 0; i + wanted.length <= words.length; i++) {
    const hit = wanted.every((text, n) => (n === wanted.length - 1 ? (n === 0 && text.length > 2 ? words[i].includes(text) : words[i + n].startsWith(text)) : words[i + n] === text));
    if (hit) out.push(placed.slice(i, i + wanted.length).map(({ key }) => key));
  }
  return out;
}
