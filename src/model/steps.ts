import { formatTime } from './format';
import type { History } from './history';
import type { Project } from './project';
import { totalDuration } from './timeline';
import type { Clip } from './types';

export interface Step {
  /** Az állapot sorszáma, amihez ez a lépés vezetett. */
  index: number;
  label: string;
  /** Ekkora lett tőle a videó. */
  length: number;
}

const QUOTE = 28;
const quote = (text: string) => {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean ? ` „${clean.length > QUOTE ? `${clean.slice(0, QUOTE - 1).trim()}…` : clean}”` : '';
};

/** Listák: mi került bele, mi tűnt el, mi változott. */
const LISTS: [keyof Project, string, (item: never) => string][] = [
  ['titles', 'Cím', (t: { text: string; sub?: string; style: string }) => (t.style === 'sign' || t.style === 'sticker' ? '' : quote(t.style === 'chart' ? t.sub || 'diagram' : t.text))],
  ['inserts', 'Bevágott kép', () => ''],
  ['covers', 'Kitakarás', () => ''],
  ['sounds', 'Hang', (s: { name: string }) => quote(s.name)],
  ['songs', 'Zeneváltás', () => ''],
  ['focuses', 'Ráközelítés', () => ''],
  ['notes', 'Jegyzet', (n: { text: string }) => quote(n.text)],
  ['shorts', 'Shorts-részlet', () => ''],
  ['subtitles', 'Felirat', () => ''],
  ['english', 'Angol felirat', () => ''],
  ['german', 'Német felirat', () => ''],
  ['captions', 'Shorts-felirat', () => ''],
  ['thumbs', 'Bélyegkép', () => ''],
];
const SETTINGS: [(keyof Project)[], string][] = [
  [['music'], 'Háttérzene'], [['logo'], 'Logó'], [['zoom'], 'Vágások elrejtése'], [['look', 'lut'], 'Színstílus'], [['grades'], 'Összeszínezés'], [['frame'], 'Kép alakja'], [['bar'], 'Haladásjelző csík'], [['wave'], 'Hanghullám'],
  [['chapters'], 'Fejezetek'], [['headline'], 'A videó címe'], [['about'], 'Leírás'], [['hideFaces'], 'Arcok kitakarása'], [['endCard'], 'Záróképernyő'], [['dubs'], 'Külön mikrofon vagy kamera'],
  [['format', 'follow', 'framePath', 'fitShort'], 'Shorts kerete'], [['showSubtitles', 'spokenColor', 'captionStyle', 'titleColors'], 'Felirat kinézete'],
];

/** A fájlok nem hasonlíthatók szövegként; az azonosítójuk elég. */
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

function describeClips(before: readonly Clip[], after: readonly Clip[]): string | null {
  if (same(before, after)) return null;
  const old = new Map(before.map((c) => [c.id, c]));
  const fresh = after.filter((c) => !old.has(c.id));
  const gone = before.filter((c) => !after.some((a) => a.id === c.id));
  const gain = totalDuration(after) - totalDuration(before);
  const known = new Set(before.map((c) => c.sourceId));
  if (fresh.some((c) => !known.has(c.sourceId)) && gain > 0.01 && gone.length === 0) return fresh.some((c) => c.fixed) ? 'Intró vagy outró' : fresh.some((c) => c.card) ? 'Címkártya' : fresh.some((c) => c.freeze) ? (fresh.some((c) => c.drift) ? 'Fotók' : 'Állókép') : 'Videó hozzáadása';
  if (fresh.some((c) => c.freeze)) return 'Kimerevítés';
  if (gain < -0.01) {
    const shorter = `, ${formatTime(-gain)} kikerült`;
    if (gone.length === 1 && fresh.length === 0 && after.length === before.length - 1) return `Darab törlése${shorter}`;
    if (after.length === before.length && fresh.length === 0) {
      const changed = after.filter((c) => !same(c, old.get(c.id)));
      if (changed.length > 0 && changed.every((c) => !same(c.speed, old.get(c.id)!.speed))) return 'Sebesség';
      return changed.length === 1 ? `Rövidítés${shorter}` : `Részek kivágása${shorter}`;
    }
    return `Részek kivágása${shorter}`;
  }
  const kept = after.flatMap((c) => (old.has(c.id) ? [[old.get(c.id)!, c] as const] : []));
  const differs = (key: keyof Clip) => kept.some(([a, b]) => !same(a[key], b[key]));
  if (fresh.length === 1 && before.some((c) => c.sourceId === fresh[0].sourceId && c.in === fresh[0].in && c.out === fresh[0].out)) return 'Darab másolása';
  if (fresh.length > 0) return gain > 0.01 ? 'Visszatett rész' : 'Kettévágás';
  if (differs('sourceId')) return 'A darab átalakítása';
  if (differs('speed')) return 'Sebesség';
  if (differs('muted')) return kept.some(([a, b]) => !a.muted && b.muted) ? 'Némítás' : 'Hang vissza';
  if (differs('gain')) return 'Hangerő';
  if (differs('fadeIn') || differs('fadeOut')) return 'Hang úsztatása';
  if (differs('lead') || differs('tail')) return 'Átnyúló hang';
  if (differs('view')) return 'Kép igazítása';
  if (differs('drift')) return 'Élő közelítés';
  if (differs('dissolve')) return 'Átmenet';
  if (differs('freeze')) return 'Állókép hossza';
  if (differs('in') || differs('out')) return gain > 0.01 ? 'Darab hosszabbítása' : 'Vágás igazítása';
  if (kept.some(([, b], i) => before[i]?.id !== b.id)) return 'Átrendezés';
  return 'Módosítás';
}

/** Mi változott két állapot között, egy-két szóban. */
export function describeChange(before: Project, after: Project): string {
  const clips = describeClips(before.clips, after.clips);
  if (clips) return clips;
  for (const [key, name, detail] of LISTS) {
    const [a, b] = [before[key], after[key]] as unknown as [{ id?: string }[], { id?: string }[]];
    if (same(a, b)) continue;
    const added = b.find((item) => !a.some((x) => x.id === item.id));
    const removed = a.find((item) => !b.some((x) => x.id === item.id));
    if (added && a.length > 0 && b.length - a.length > 1) return `${name}: ${b.length - a.length} új`;
    if (added) return `${name}${detail(added as never)}`;
    if (removed) return `${name}${detail(removed as never)} törlése`;
    return `${name}${detail((b.find((item, i) => !same(item, a[i])) ?? b[0]) as never)} módosítása`;
  }
  for (const [keys, name] of SETTINGS) {
    const changed = keys.filter((key) => !same(before[key], after[key]));
    if (changed.length === 0) continue;
    return changed.every((key) => before[key] && !after[key]) ? `${name} törlése` : name;
  }
  return 'Módosítás';
}

/** A munka lépései sorban; az első az, amikor megnyitotta. */
export function stepsOf({ past, present, future }: History): Step[] {
  const all = [...past, present, ...future];
  return all.slice(1).map((state, i) => ({ index: i + 1, label: i === 0 && past[0]?.clips.length === 0 ? 'Megnyitás' : describeChange(all[i], state), length: totalDuration(state.clips) }));
}
