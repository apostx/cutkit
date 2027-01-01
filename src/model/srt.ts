import type { PlacedTitle } from './titles';

const two = (n: number) => String(n).padStart(2, '0');
/** 01:02:03,456 */
function stamp(seconds: number): string {
  const ms = Math.round(seconds * 1000);
  return `${two(Math.floor(ms / 3_600_000))}:${two(Math.floor(ms / 60_000) % 60)}:${two(Math.floor(ms / 1000) % 60)},${String(ms % 1000).padStart(3, '0')}`;
}

/** Ennél hosszabb sort kettőbe törünk, lehetőleg középen. */
const ROW = 42;
export function balance(text: string): string[] {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (clean.length <= ROW) return [clean];
  const spaces = [...clean.matchAll(/ /g)].map(({ index }) => index);
  if (spaces.length === 0) return [clean];
  // Írásjel után természetesebb a törés, ha nem esik messze a középtől.
  const cost = (at: number) => Math.abs(at - clean.length / 2) - (/[,;:.!?–]/.test(clean[at - 1]) ? 8 : 0);
  const middle = spaces.reduce((best, at) => (cost(at) < cost(best) ? at : best));
  return [clean.slice(0, middle), clean.slice(middle + 1)];
}

/** Feliratfájl, amit a YouTube és a lejátszók is ismernek. */
export const srtFile = (lines: readonly PlacedTitle[], name: string) => new File([toSrt(lines)], `${name}.srt`, { type: 'application/x-subrip' });

export const toSrt = (lines: readonly PlacedTitle[]): string => lines
  .filter(({ title }) => title.text.trim())
  .map(({ from, to, title }, i) => `${i + 1}\r\n${stamp(from)} --> ${stamp(to)}\r\n${balance(title.text).join('\r\n')}\r\n`)
  .join('\r\n');
