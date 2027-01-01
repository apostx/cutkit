import { NO_CHAPTERS, type Chapters } from './chapters';
import type { Cover } from './covers';
import type { Insert } from './inserts';
import type { Logo } from './logo';
import type { PathPoint } from './path';
import type { Title } from './titles';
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
}

export const EMPTY_PROJECT: Project = { clips: [], zoom: NO_ZOOM, chapters: NO_CHAPTERS, titles: [], captions: [], music: null, inserts: [], covers: [], framePath: [], logo: null };
