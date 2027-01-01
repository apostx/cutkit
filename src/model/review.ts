import { anchor, newId } from './timeline';
import { noteAt, type Note } from './notes';
import type { Clip } from './types';

/** A legutóbbi nézőpéldány: az időkódjai az akkori vágáshoz tartoznak. */
export interface Review {
  at: number;
  clips: Clip[];
}

export interface Opinion {
  time: number;
  text: string;
}

/** 1:23, 1:02:03, 1:23,4; elöl zárójel, csillag vagy gondolatjel is állhat. */
const CODE = /(?:^|[\s([@])(?:(\d{1,2}):)?(\d{1,3}):([0-5]\d)(?:[.,](\d))?(?!\d)/;
const LINE = new RegExp(`^(.{0,40}?)${CODE.source}(?:\\s*[-–—]\\s*(?:\\d{1,2}:)?\\d{1,3}:[0-5]\\d(?:[.,]\\d)?)?[\\])]?\\s*[-–—:.,)]*\\s*(.*)$`);

/**
 * Megjegyzések egy bemásolt üzenetből: amelyik sorban időkód van, abból jegyzet lesz; az utána következő, idő nélküli sorok
 * hozzá tartoznak. A `loose` az, amihez nem volt idő.
 */
export function parseOpinions(text: string): { found: Opinion[]; loose: string[] } {
  const found: Opinion[] = [];
  const loose: string[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim().replace(/^[•*·-]\s+/, '');
    if (!line) continue;
    const match = LINE.exec(line);
    if (!match) {
      const last = found[found.length - 1];
      if (last) last.text = [last.text, line].filter(Boolean).join(' ');
      else loose.push(line);
      continue;
    }
    const [, before, hours, minutes, seconds, tenth, after] = match;
    // Az idő elé írt név vagy szöveg is számít.
    const words = [before.trim().replace(/[:\-–—]+$/, '').trim(), after.trim()].filter(Boolean).join(': ');
    found.push({ time: Number(hours ?? 0) * 3600 + Number(minutes) * 60 + Number(seconds) + Number(tenth ?? 0) / 10, text: words });
  }
  return { found: found.map((o) => ({ ...o, text: o.text || 'Megjegyzés' })), loose };
}

/** A megjegyzések jegyzetként, a helyükön; `gone`: ennyi szólt olyan részhez, ami közben kikerült vagy a videó végén túl van. */
export function toNotes(opinions: readonly Opinion[], seen: readonly Clip[], now: readonly Clip[], total: number): { notes: Note[]; gone: number } {
  const notes = opinions.flatMap(({ time, text }) => {
    if (time > total + 1) return [];
    const note = noteAt(seen, Math.min(time, Math.max(0, total - 0.05)), text.slice(0, 200));
    const place = note && anchor(now, note);
    return note && place && place.missed < 3 ? [{ ...note, id: newId() }] : [];
  });
  return { notes, gone: opinions.length - notes.length };
}
