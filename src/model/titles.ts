import type { Range } from '../audio/silence';
import type { Line } from '../speech/lines';
import { anchor, clipLength, locate, newId, speedOf, totalDuration } from './timeline';
import type { ChartKind } from './chart';
import type { PathPoint } from './path';
import type { Clip, Segment } from './types';

/** Névtábla: alul, egy kisebb második sorral. Nagy cím: középen. A felirat a beszédet követi: `caption` a Shortson nagyban, pár szavanként, `subtitle` rendes videón. A `sign` rajzolt jel, a `list` soronként megjelenő lista, a `count` visszaszámláló, a `sticker` a Tetszik és a Feliratkozás gomb, a `chart` animált diagram, a `card` a címkártya szövege, a `typed` betűnként jelenik meg, a `tag` egy mozgó dologra mutató címke, a `qr` beolvasható kód a `text` linkjével. */
export type TitleStyle = 'name' | 'big' | 'caption' | 'subtitle' | 'sign' | 'list' | 'count' | 'sticker' | 'chart' | 'card' | 'typed' | 'tag' | 'qr';

export type StickerKind = 'subscribe' | 'like' | 'both';
/** Hogyan jelenik meg: egyszerre (true), csak beúszva, csak kiúszva, vagy mindkettő (false). */
export type Still = boolean | 'in' | 'out';

export type SignShape = 'arrow' | 'circle' | 'box';
/** Rajzolt jel két pontja a kép méretének arányában: a nyíl az elsőtől a másodikig mutat, a többi a két sarok közé esik. */
export interface Sign {
  shape: SignShape;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}
export const isSpeech = (style: TitleStyle) => style === 'caption' || style === 'subtitle';

/** Saját hely: a közepe a kép méretének arányában, és hányszoros a szokásos mérethez képest. */
export interface Spot {
  x: number;
  y: number;
  scale: number;
}

export interface TitleLook {
  style: TitleStyle;
  text: string;
  /** A névtábla második sora. */
  sub: string;
  color: string;
  /** Ha máshová húzták; enélkül a stílus szokásos helyén van. */
  spot?: Spot;
  /** Csak a rajzolt jelnél. */
  sign?: Sign;
  /** Csak a gomboknál. */
  sticker?: StickerKind;
  /** Csak a diagramnál. */
  chart?: ChartKind;
  /** Csak a követő címkénél: hol van, amire mutat, a felvétel képén. */
  points?: PathPoint[];
}

/** Szöveg a képen. A felvétel idejéhez kötjük, így későbbi vágások után is a jelenetnél marad. */
export interface Title extends TitleLook {
  id: string;
  sourceId: string;
  time: number;
  /** Ennyi ideig látszik a kész videóban. */
  length: number;
  /** Feliratnál: a felismerő nem volt biztos benne, és még nem nézte át senki. */
  unsure?: boolean;
  /** Feliratnál: mikor hangzanak el a szavai, a megjelenéstől számítva. */
  spoken?: Range[];
}

/** Egy mozgó kép helye a kész videó egy pillanatában, a kép méretének arányában. */
export interface TrackSpot {
  at: number;
  x: number;
  y: number;
}

/** Hol tart az úton; a pontok között egyenletesen halad, a két végén megáll. */
export function trackAt(track: readonly TrackSpot[], time: number): { x: number; y: number } {
  let [low, high] = [0, track.length - 1];
  if (time <= track[low].at) return track[low];
  if (time >= track[high].at) return track[high];
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (track[middle].at <= time) low = middle;
    else high = middle;
  }
  const [a, b] = [track[low], track[high]];
  const part = (time - a.at) / Math.max(1e-6, b.at - a.at);
  return { x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part };
}

export interface PlacedTitle {
  from: number;
  to: number;
  title: Title;
  /** Feliratnál: az épp kimondott szó ezzel a színnel. */
  spokenColor?: string | null;
  /** Feliratnál: hogyan jelenik meg. */
  captionStyle?: CaptionStyle;
  /** Követő címkénél: hol van épp, amire mutat, a kész képen. */
  track?: TrackSpot[];
}

/** Egyszerű sor; szavanként felpattanó; az épp kimondott szó mögött színes doboz; az egész sor színes sávon. */
export type CaptionStyle = 'plain' | 'pop' | 'box' | 'band';

export const TITLE_COLORS = [['#ffffff', 'Fehér'], ['#ffd23f', 'Sárga'], ['#ff5a36', 'Piros'], ['#2fc7a1', 'Zöld'], ['#4aa8ff', 'Kék']] as const;
export const DEFAULT_COLOR: Record<TitleStyle, string> = { name: '#ff5a36', big: '#ffffff', caption: '#ffffff', subtitle: '#ffffff', sign: '#ff5a36', list: '#ff5a36', count: '#ffffff', sticker: '#ff5a36', chart: '#4aa8ff', card: '#ffffff', typed: '#ffffff', tag: '#ffd23f', qr: '#ffffff' };
export const TITLE_LENGTHS = [3, 5, 8];

/** Ennél rövidebb időre nem villantjuk fel. */
const SHORTEST = 0.3;
/** A felpattanó szó ennyi idő alatt éri el a méretét. */
const POP = 0.18;
/** Mekkora a felpattanó szó a megjelenése után ennyivel: kicsiről indul, kicsit túllő, aztán megáll. */
export function popScale(since: number): number {
  const t = Math.min(1, Math.max(0, since / POP));
  return t < 0.6 ? 0.6 + 0.52 * (t / 0.6) : 1.12 - 0.12 * ((t - 0.6) / 0.4);
}

const FADE_IN = 0.35;
const FADE_OUT = 0.3;

/** Új cím a lejátszófejnél; a videó legvégén kicsit előrébb, hogy legyen ideje látszani. */
export function titleAt(clips: readonly Clip[], time: number, look: TitleLook, length: number): Title | null {
  const position = locate(clips, Math.min(time, Math.max(0, totalDuration(clips) - length)));
  return position && { ...look, id: newId(), sourceId: clips[position.index].sourceId, time: position.sourceTime, length };
}

export function placeTitles(titles: readonly Title[], clips: readonly Clip[]): PlacedTitle[] {
  const total = totalDuration(clips);
  const placed = titles.flatMap((title): PlacedTitle[] => {
    const found = anchor(clips, title);
    // Ha a jelenetét kivágták, a cím sem kell. Ha csak az eleje hiányzik, a maradéknál jelenik meg.
    if (!found || found.missed >= title.length || !title.text.trim()) return [];
    return [{ from: found.at, to: Math.min(total, found.at + title.length), title }];
  }).sort((a, b) => a.from - b.from);
  // Egy helyen egyszerre egy szöveg lehet: az újabb leváltja az előzőt. Jel és saját helyre tett cím egyszerre több is lehet.
  placed.forEach((item, i) => {
    if (item.title.style === 'sign' || item.title.style === 'tag' || item.title.spot) return;
    const next = placed.slice(i + 1).find((other) => other.title.style === item.title.style && !other.title.spot);
    if (next) item.to = Math.min(item.to, next.from);
  });
  return placed.filter((item) => item.to - item.from >= SHORTEST);
}

/** Mint a placeTitles, de a szerkesztés közben kiürített sorok is benne maradnak. */
export const placeDrafts = (titles: readonly Title[], clips: readonly Clip[]): PlacedTitle[] => {
  const originals = new Map(titles.map((t) => [t.id, t]));
  return placeTitles(titles.map((t) => ({ ...t, text: '…' })), clips).map((item) => ({ ...item, title: originals.get(item.title.id)! }));
};

/** A kész videó [from, to) részére eső címek, a rész elejétől számolva. */
export const sliceTitles = (placed: readonly PlacedTitle[], from: number, to: number): PlacedTitle[] => placed
  .filter((item) => Math.min(item.to, to) - Math.max(item.from, from) >= SHORTEST)
  .map((item) => ({ ...item, from: item.from - from, to: item.to - from, ...(item.track && { track: item.track.map((p) => ({ ...p, at: p.at - from })) }) }));

/** A jel helye a kivágott képen; null, ha oda már nem esik. `left` és `top` a kivágás sarka, minden 0–1 közti arányban. */
export function cropSign(sign: Sign, left: number, top: number, width: number, height: number): Sign | null {
  const [x1, x2] = [sign.x1, sign.x2].map((x) => (x - left) / width);
  const [y1, y2] = [sign.y1, sign.y2].map((y) => (y - top) / height);
  const hidden = Math.max(x1, x2) < 0 || Math.min(x1, x2) > 1 || Math.max(y1, y2) < 0 || Math.min(y1, y2) > 1;
  return hidden ? null : { ...sign, x1, y1, x2, y2 };
}

const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** Megjelenés és eltűnés: átlátszóság 0–1, és hogy a kép rövidebb oldalához mérve mennyivel van lejjebb a helyénél. */
export function titleMotion({ from, to, still }: Range & { still?: Still }, time: number): { alpha: number; drop: number } | null {
  if (time < from || time >= to) return null;
  if (still === true) return { alpha: 1, drop: 0 }; // a felirat együtt vált a beszéddel, nem úszik
  const shown = still === 'out' ? 1 : smooth((time - from) / FADE_IN);
  const alpha = Math.min(shown, still === 'in' ? 1 : smooth((to - time) / FADE_OUT));
  return alpha > 0.002 ? { alpha, drop: (1 - shown) * 0.03 } : null;
}

/** Megjelenéskor alulról vagy balról kinő, vagy balról jobbra láthatóvá válik, `length` másodperc alatt. */
export interface Grow {
  way: 'up' | 'right' | 'reveal' | 'type';
  length: number;
  /** Gépelésnél: a sor szélességének mekkora része látszik az első, második… betű után. */
  stops?: number[];
}

/** Hol tart a kinövés: ennyivel van eltolva a kép, és a kép melyik része látszik, a mérete arányában. */
export function growth(grow: Grow | undefined, since: number): { x: number; y: number; visible: number } | null {
  if (!grow || since >= grow.length) return null;
  if (grow.way === 'type') return { x: 0, y: 0, visible: grow.stops?.[Math.floor((Math.max(0, since) / grow.length) * grow.stops.length) - 1] ?? 0 };
  const part = 1 - (1 - Math.max(0, since / grow.length)) ** 3;
  // Az oszlop a talpa alól tolódik elő, így a lekerekített teteje végig látszik.
  return grow.way === 'up' ? { x: 0, y: 1 - part, visible: 1 } : grow.way === 'right' ? { x: part - 1, y: 0, visible: 1 } : { x: 0, y: 0, visible: part };
}

/** A felismert sorok a felvételhez kötve; `start` = hol kezdődik a részlet a kész videóban. */
export function captionsFrom(lines: readonly Line[], clips: readonly Clip[], start: number, style: 'caption' | 'subtitle' = 'caption'): Title[] {
  return lines.flatMap(({ from, to, text, unsure, spoken }): Title[] => {
    const position = locate(clips, start + from);
    if (!position) return [];
    return [{
      id: newId(), sourceId: clips[position.index].sourceId, time: position.sourceTime, length: to - from,
      style, text, sub: '', color: DEFAULT_COLOR[style], ...(unsure && { unsure }),
      spoken: spoken.map((w) => ({ from: w.from - from, to: w.to - from })),
    }];
  });
}

/** Mettől meddig van kiemelve a felirat egyes szavai közül melyik. Átírt sornál a szavak a hosszuk arányában kapnak időt. */
export function spokenWords({ from, to, title }: PlacedTitle): (Range & { index: number })[] {
  const { spoken } = title;
  const words = title.text.trim().split(/\s+/);
  if (!spoken?.length || !words[0]) return [];
  let starts = spoken.map((w) => w.from);
  if (spoken.length !== words.length) {
    const [first, last] = [spoken[0].from, spoken[spoken.length - 1].to];
    const letters = words.reduce((sum, w) => sum + w.length + 1, 0);
    let before = 0;
    starts = words.map((w) => {
      const start = first + ((last - first) * before) / letters;
      before += w.length + 1;
      return start;
    });
  }
  // A következő szóig marad kiemelve, hogy ne villogjon.
  return starts.map((start, index) => ({ index, from: Math.max(from, from + start), to: Math.min(to, index + 1 < starts.length ? from + starts[index + 1] : to) }))
    .filter((w) => w.to - w.from > 0.01);
}

export type PaintedSegment = Segment & { painted?: boolean };

/** A címek alatti részeket külön szakaszokra bontja, mert csak azokat kell újrakódolni. */
export function splitPainted(segments: readonly Segment[], ranges: readonly Range[]): PaintedSegment[] {
  /** Ennél rövidebb maradékot nem hagyunk meg külön. */
  const crumb = 0.05;
  const out: PaintedSegment[] = [];
  let start = 0;
  for (const segment of segments) {
    const end = start + clipLength(segment);
    const under = ranges.filter((r) => r.to > start && r.from < end).sort((a, b) => a.from - b.from);
    if (speedOf(segment) !== 1) {
      out.push(under.length ? { ...segment, painted: true } : segment); // ez egyébként is egészben kódolódik újra
    } else {
      const base = segment.in - start;
      let at = start;
      const add = (to: number, painted: boolean) => {
        if (to <= at) return;
        out.push({ ...segment, in: at === start ? segment.in : at + base, out: to === end ? segment.out : to + base, ...(painted && { painted }) });
        at = to;
      };
      for (const range of under) {
        if (range.from - at > crumb) add(range.from, false);
        add(end - range.to > crumb ? Math.max(at, range.to) : end, true);
      }
      add(end, false);
    }
    start = end;
  }
  return out;
}
