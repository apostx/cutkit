import type { Turn } from '../media/turn';
import { NO_CHAPTERS, type Chapters } from './chapters';
import type { Cover } from './covers';
import type { Insert } from './inserts';
import type { Logo } from './logo';
import type { PathPoint } from './path';
import type { Dub, SoundItem } from './sounds';
import { NO_FACES, type FaceMap, type HideFaces } from './faces';
import type { ShortFormat, ShortMark } from './shorts';
import { NO_TRANSCRIPT, type Transcript } from './transcript';
import type { Title, TitleStyle } from './titles';
import type { Clip, Music } from './types';
import { NO_ZOOM, type Zoom } from './zoom';

/** Minden, amit a felhasználó szerkeszt. Ez kerül az előzményekbe és az automatikus mentésbe. */
export interface Project {
  clips: Clip[];
  zoom: Zoom;
  chapters: Chapters;
  titles: Title[];
  /** A Shorts felirata. */
  captions: Title[];
  music: Music | null;
  /** Videók és fotók a kép fölött. */
  inserts: Insert[];
  covers: Cover[];
  /** A Shorts keretének útja; üres, ha a keret egy helyben áll. */
  framePath: PathPoint[];
  logo: Logo | null;
  /** Narráció és hangeffektek. */
  sounds: SoundItem[];
  /** Külön mikrofonok hangja, felvételenként. */
  dubs: Record<string, Dub>;
  /** A címek utoljára választott színe, stílusonként. */
  titleColors: Partial<Record<TitleStyle, string>>;
  /** Összegyűjtött Shorts-részletek. */
  shorts: ShortMark[];
  /** A leírt beszéd. Nem szerkesztés, ezért a visszavonás nem nyúl hozzá. */
  transcript: Transcript;
  /** A teljes videó felirata, és hogy a képre is rákerüljön-e. */
  subtitles: Title[];
  showSubtitles: boolean;
  /** A feliratban az épp kimondott szó színe, vagy null, ha nincs kiemelve. */
  spokenColor: string | null;
  /** A felvételeken talált arcok. Ez sem szerkesztés. */
  faces: FaceMap;
  /** Színstílus a teljes videón, az intró és az outró kivételével; a LOOKS egyike. */
  look: string | null;
  /** Milyen arányú a kivágott részlet. */
  format: ShortFormat;
  /** A Shorts kerete magától követi az arcot; `picks` akiket előnyben részesít, a legutóbb választott elöl. */
  follow: { picks: string[] } | null;
  /** Minden arc kitakarva, kivéve akiket meg kell hagyni. */
  hideFaces: HideFaces | null;
}

export const EMPTY_PROJECT: Project = { clips: [], zoom: NO_ZOOM, chapters: NO_CHAPTERS, titles: [], captions: [], music: null, inserts: [], covers: [], framePath: [], logo: null, sounds: [], dubs: {}, titleColors: {}, shorts: [], transcript: NO_TRANSCRIPT, spokenColor: null, subtitles: [], showSubtitles: false, faces: NO_FACES, look: null, format: 'shorts', follow: null, hideFaces: null };

/** Az elforgatott képen ide kerül az eredeti kép (x, y) pontja. */
const turnedPoint = ({ x, y }: { x: number; y: number }, by: Turn) => (by === 90 ? { x: 1 - y, y: x } : by === 180 ? { x: 1 - x, y: 1 - y } : { x: y, y: 1 - x });

/** A projekt egyik felvételét lecseréli az elforgatott változatára; minden, ami hozzá kötődik, vele megy. */
export function turnSource(project: Project, from: string, to: string, by: Turn): Project {
  const swap = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(swap);
    if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return value;
    const entries = Object.entries(value).map(([key, v]) => [key, key === 'sourceId' && v === from ? to : swap(v)]);
    return Object.fromEntries(entries);
  };
  const { faces, transcript, music, dubs, ...rest } = project;
  const turnPoints = <T extends { sourceId: string; x: number; y: number }>(points: T[]) =>
    points.map((p) => (p.sourceId === from ? { ...p, sourceId: to, ...turnedPoint(p, by) } : p));
  const { [from]: dub, ...others } = dubs;
  return {
    ...(swap(rest) as typeof rest),
    covers: project.covers.map((cover) => ({ ...cover, sourceId: cover.sourceId === from ? to : cover.sourceId, points: turnPoints(cover.points) })),
    framePath: turnPoints(project.framePath),
    faces, music,
    dubs: dub ? { ...others, [to]: dub } : dubs,
    // A beszéd ugyanaz: nem kell újra leírni.
    transcript: {
      words: [...transcript.words, ...transcript.words.filter((w) => w.sourceId === from).map((w) => ({ ...w, sourceId: to }))],
      heard: [...transcript.heard, ...transcript.heard.filter((h) => h.sourceId === from).map((h) => ({ ...h, sourceId: to }))],
    },
  };
}
