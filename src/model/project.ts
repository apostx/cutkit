import { NO_CHAPTERS, type Chapters } from './chapters';
import type { Cover } from './covers';
import type { Insert } from './inserts';
import type { Logo } from './logo';
import type { PathPoint } from './path';
import type { Dub, SoundItem } from './sounds';
import { NO_FACES, type FaceMap, type HideFaces } from './faces';
import type { ShortMark } from './shorts';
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
  /** A Shorts kerete magától követi az arcot; `picks` akiket előnyben részesít, a legutóbb választott elöl. */
  follow: { picks: string[] } | null;
  /** Minden arc kitakarva, kivéve akiket meg kell hagyni. */
  hideFaces: HideFaces | null;
}

export const EMPTY_PROJECT: Project = { clips: [], zoom: NO_ZOOM, chapters: NO_CHAPTERS, titles: [], captions: [], music: null, inserts: [], covers: [], framePath: [], logo: null, sounds: [], dubs: {}, titleColors: {}, shorts: [], transcript: NO_TRANSCRIPT, spokenColor: null, subtitles: [], showSubtitles: false, faces: NO_FACES, follow: null, hideFaces: null };
