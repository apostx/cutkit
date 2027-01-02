import { newId } from './timeline';
import { DEFAULT_COLOR, type PlacedTitle, type Title } from './titles';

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

export interface Cue {
  from: number;
  to: number;
  text: string;
}

const TIME = /(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})/;
const seconds = (match: RegExpExecArray) => Number(match[1] ?? 0) * 3600 + Number(match[2]) * 60 + Number(match[3]) + Number(match[4].padEnd(3, '0')) / 1000;

/** SRT vagy WebVTT sorai. A formázás (dőlt betű, hely) elmarad, a kétsoros felirat egy sorba kerül. */
export function parseSubtitles(text: string): Cue[] {
  const cues: Cue[] = [];
  for (const block of text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/)) {
    const lines = block.split('\n');
    const at = lines.findIndex((line) => line.includes('-->'));
    if (at < 0) continue;
    const [start, end] = lines[at].split('-->').map((part) => TIME.exec(part));
    if (!start || !end) continue;
    const words = lines.slice(at + 1).join(' ').replace(/<[^>]*>|\{[^}]*\}/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
    const [from, to] = [seconds(start), seconds(end)];
    if (words && to > from) cues.push({ from, to, text: words });
  }
  return cues.sort((a, b) => a.from - b.from);
}

/** A fájl szövege; a régi magyar feliratfájlok nem UTF-8-ban vannak. */
export function decodeSubtitles(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1250').decode(bytes);
  }
}

/** Az eredeti, vágatlan felvételhez készült sorok a felvétel idejéhez kötve. */
export const linesForSource = (cues: readonly Cue[], sourceId: string): Title[] => cues.map(({ from, to, text }) => (
  { id: newId(), sourceId, time: from, length: to - from, style: 'subtitle', text, sub: '', color: DEFAULT_COLOR.subtitle }));
