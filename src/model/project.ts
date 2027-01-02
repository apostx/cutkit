import type { Turn } from '../media/turn';
import { NO_CHAPTERS, type Chapters } from './chapters';
import type { Cover } from './covers';
import type { Insert } from './inserts';
import type { Matrix34 } from './grade';
import type { Logo } from './logo';
import type { Lut } from './lut';
import type { Note } from './notes';
import type { Review } from './review';
import type { Focus } from './focus';
import { PLAIN_FRAME, type Frame } from './frame';
import type { ProgressBar } from '../picture/bar';
import type { SoundWave } from './wave';
import type { ThumbDesign } from './thumbs';
import type { PathPoint } from './path';
import type { Dub, SoundItem } from './sounds';
import { NO_FACES, type FaceMap, type HideFaces } from './faces';
import type { ShortFormat, ShortMark } from './shorts';
import { NO_TRANSCRIPT, type Transcript } from './transcript';
import type { SongPart } from './songs';
import type { CaptionStyle, Title, TitleStyle } from './titles';
import type { Range } from '../audio/silence';
import { clipLength, continues, newId, speedOf } from './timeline';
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
  /** Ahol másik zenére vált, vagy elhallgat. */
  songs: SongPart[];
  subtitles: Title[];
  /** Ugyanaz angolul, csak feliratfájlba. */
  english: Title[];
  /** És németül, az angolból. */
  german: Title[];
  showSubtitles: boolean;
  /** A feliratban az épp kimondott szó színe, vagy null, ha nincs kiemelve. */
  spokenColor: string | null;
  /** Hogyan jelenjen meg a Shorts felirata. */
  captionStyle: CaptionStyle;
  /** A felvételeken talált arcok. Ez sem szerkesztés. */
  faces: FaceMap;
  /** Színstílus a teljes videón, az intró és az outró kivételével; a LOOKS egyike. */
  look: string | null;
  /** A betöltött színfájl, ha van; a `look` ilyenkor erre mutathat. */
  lut: Lut | null;
  /** Felvételenként az összeszínezés mátrixa. */
  grades: Record<string, Matrix34>;
  /** Milyen arányú a kivágott részlet. */
  format: ShortFormat;
  /** A Shorts kerete magától követi az arcot; `picks` akiket előnyben részesít, a legutóbb választott elöl. */
  follow: { picks: string[] } | null;
  /** Minden arc kitakarva, kivéve akiket meg kell hagyni. */
  hideFaces: HideFaces | null;
  /** Jegyzetek magadnak. */
  notes: Note[];
  /** Az utolsó elküldött nézőpéldány. Nem szerkesztés, csak a vélemények helyéhez kell. */
  review: Review | null;
  /** A videó végére tett záróképernyő; a kép maga egy felvétel. */
  endCard: EndCard | null;
  /** Ráközelítések egy-egy részletre. */
  focuses: Focus[];
  /** A kép alakja, és mi legyen a más alakú darabok szélén. */
  frame: Frame;
  bar: ProgressBar | null;
  /** Mozgó hanghullám a képen. */
  wave: SoundWave | null;
  /** A Shorts nem vág a képből, hanem elmosott háttér elé teszi az egészet. */
  fitShort: boolean;
  /** A videó YouTube-címe. */
  headline: string;
  /** A YouTube-leírás eleje: miről szól ez a videó. */
  about: string;
  /** Bélyegkép-tervek, legfeljebb három, hogy össze lehessen hasonlítani őket. */
  thumbs: ThumbDesign[];
}

export interface EndCard {
  sourceId: string;
  layout: 'one' | 'two';
  text: string;
  /** `last`: az utolsó kocka elmosva; egyébként egy szín, vagy saját kép. */
  back: 'last' | 'photo' | `#${string}`;
}

export const EMPTY_PROJECT: Project = { clips: [], zoom: NO_ZOOM, chapters: NO_CHAPTERS, titles: [], captions: [], music: null, inserts: [], covers: [], framePath: [], logo: null, sounds: [], dubs: {}, titleColors: {}, shorts: [], transcript: NO_TRANSCRIPT, spokenColor: null, songs: [], captionStyle: 'plain', subtitles: [], english: [], german: [], showSubtitles: false, faces: NO_FACES, look: null, lut: null, grades: {}, format: 'shorts', follow: null, hideFaces: null, notes: [], review: null, endCard: null, headline: '', about: '', thumbs: [], focuses: [], frame: PLAIN_FRAME, bar: null, wave: null, fitShort: false };

type Spot = { sourceId: string; time: number };

/** Minden, ami egy pillanathoz kötődik, de nem a kép egy pontjához: címek, feliratok, hangok, fejezetek… */
function moveSpots(project: Project, to: (spot: Spot) => Spot | null): Project {
  const move = <T extends Spot>(items: T[]): T[] => items.map((item) => ({ ...item, ...to(item) }));
  return {
    ...project,
    titles: move(project.titles), captions: move(project.captions), songs: move(project.songs), subtitles: move(project.subtitles), english: move(project.english), german: move(project.german), inserts: move(project.inserts),
    sounds: move(project.sounds), shorts: move(project.shorts), notes: move(project.notes), thumbs: move(project.thumbs), focuses: move(project.focuses), chapters: { ...project.chapters, items: move(project.chapters.items) },
  };
}

/** A leírt beszéd egy része egy másik felvétel idejében is. */
function copyWords({ words, heard }: Transcript, from: string, start: number, end: number, to: string, shift: number): Transcript {
  const copy = <T extends { sourceId: string; from: number; to: number }>(items: T[]) => [
    ...items, ...items.filter((w) => w.sourceId === from && w.to > start && w.from < end).map((w) => ({ ...w, sourceId: to, from: Math.max(w.from, start) + shift, to: Math.min(w.to, end) + shift })),
  ];
  return { words: copy(words), heard: copy(heard) };
}

/**
 * Egy darabot lecserél az átalakított másolatára, ami csak ezt a darabot tartalmazza, 0-tól. Amit erre a részre tettek
 * (címek, hangok, kitakarás), vele megy; `place` megadja, hová került a kép egy pontja a felvétel adott pillanatában, `pace` pedig,
 * hogy a másolat melyik pillanatába, ha annak más a tempója.
 */
export function swapClip(project: Project, clipId: string, made: { id: string; duration: number }, place?: (time: number, x: number, y: number) => { x: number; y: number }, pace?: (since: number) => number): Project {
  const clip = project.clips.find((c) => c.id === clipId);
  if (!clip) return project;
  const { sourceId: from, in: start, out: end } = clip;
  // Az ízelítőhöz nem kötődik semmi: a címek az eredeti helyükön maradnak.
  if (clip.teaser) return { ...project, clips: project.clips.map((c) => (c.id === clipId ? { ...c, sourceId: made.id, in: 0, out: pace ? made.duration : Math.min(made.duration, end - start) } : c)) };
  const own = ({ sourceId, time }: Spot) => sourceId === from && time >= start - 1e-3 && time <= end + 1e-3;
  const to = (spot: Spot) => (own(spot) ? { sourceId: made.id, time: Math.max(0, pace ? pace(spot.time - start) : spot.time - start) } : null);
  const points = (path: PathPoint[]): PathPoint[] => {
    const kept = path.filter(own).sort((a, b) => a.time - b.time);
    // Két pont között a kamera remegése miatt is mozdul a kép, ezért a köztes helyeket is áttesszük.
    const dense = !place ? kept : kept.flatMap((p, i) => {
      const next = kept[i + 1];
      const count = next ? Math.max(1, Math.ceil((next.time - p.time) * 15)) : 1;
      return Array.from({ length: count }, (_, k): PathPoint => {
        const mix = (a: number, b: number) => a + ((b - a) * k) / count;
        const between = k === 0 ? p : { ...p, time: mix(p.time, next.time), x: mix(p.x, next.x), y: mix(p.y, next.y), ...((p.scale ?? next.scale) !== undefined && { scale: mix(p.scale ?? 1, next.scale ?? 1) }) };
        return { ...between, ...place(between.time, between.x, between.y) };
      });
    });
    return [...path.filter((p) => !own(p)), ...dense.map((p) => ({ ...p, ...to(p) }))];
  };
  const moved = moveSpots({ ...project, inserts: project.inserts.filter((i) => !i.linked) }, to);
  const linked = project.inserts.filter((i) => i.linked).flatMap((i) => {
    const [a, b] = [Math.max(i.time, start), Math.min(i.time + i.length, end)];
    return i.sourceId === from && b > a ? [i, { ...i, id: newId(), sourceId: made.id, time: a - start, length: b - a, start: i.start + a - i.time }] : [i];
  });
  return {
    ...moved, inserts: [...moved.inserts, ...linked],
    clips: project.clips.map((c) => (c.id === clipId ? { ...c, sourceId: made.id, in: 0, out: pace ? made.duration : Math.min(made.duration, end - start) } : c)),
    framePath: points(project.framePath),
    titles: moved.titles.map((title, i) => (title.points ? { ...title, points: points(project.titles[i].points!) } : title)),
    covers: project.covers.map((cover) => ({ ...cover, ...to(cover), points: points(cover.points) })),
    transcript: copyWords(project.transcript, from, start, end, made.id, -start),
  };
}

/** Egy második kamera: ugyanakkor készült, mint a fő felvétel, de `offset` másodperccel később tart. */
export interface Camera {
  id: string;
  duration: number;
  offset: number;
}

/** Mintha mindent a fő kamera vett volna fel: a második kamera darabjai és a hozzájuk kötött dolgok visszakerülnek. */
export function oneCamera(project: Project, main: string, { id, offset }: Pick<Camera, 'id' | 'offset'>): Project {
  const clips = project.clips.map((c) => (c.sourceId === id ? { ...c, sourceId: main, in: c.in - offset, out: c.out - offset } : c));
  const joined = clips.reduce<Clip[]>((list, c) => {
    const last = list[list.length - 1];
    if (!last || !c.follows || !continues(last, c)) return [...list, c];
    return [...list.slice(0, -1), { ...last, out: c.out }];
  }, []);
  return { ...moveSpots(project, (spot) => (spot.sourceId === id ? { sourceId: main, time: spot.time - offset } : null)), clips: joined };
}

/** A megadott időkben (a kész videó szerint) a második kamera képe látszik, végig a fő felvétel hangjával. */
export function twoCameras(project: Project, main: string, camera: Camera, ranges: readonly Range[]): Project {
  const { id, offset, duration } = camera;
  let start = 0;
  const clips = project.clips.flatMap((clip): Clip[] => {
    const from = start;
    start += clipLength(clip);
    if (clip.sourceId !== main || clip.fixed || clip.freeze) return [clip];
    const inSource = (time: number) => clip.in + (time - from) * speedOf(clip);
    // Ahol a második kamera épp nem vett fel, ott marad a fő kép.
    const shown = ranges.map((r) => [Math.max(clip.in, -offset, inSource(r.from)), Math.min(clip.out, duration - offset, inSource(r.to))] as const)
      .filter(([a, b]) => b - a > 0.1).sort((a, b) => a[0] - b[0]);
    const pieces: Clip[] = [];
    const { view: _, dissolve, lead, fadeIn, tail, fadeOut, ...plain } = clip;
    const add = (piece: Clip) => pieces.push(pieces.length ? { ...piece, id: newId(), follows: { sourceId: pieces[pieces.length - 1].sourceId, out: pieces[pieces.length - 1].out } } : { ...piece, ...(dissolve && { dissolve }), ...(lead && { lead }), ...(fadeIn && { fadeIn }) });
    let at = clip.in;
    for (const [a, b] of shown) {
      if (a - at > 0.05) add({ ...plain, ...(clip.view && { view: clip.view }), in: at, out: a });
      add({ ...plain, sourceId: id, in: (a - at > 0.05 ? a : at) + offset, out: b + offset });
      at = b;
    }
    if (clip.out - at > 0.05 || pieces.length === 0) add({ ...plain, ...(clip.view && { view: clip.view }), in: at, out: clip.out });
    else pieces[pieces.length - 1].out = clip.out + offset;
    Object.assign(pieces[pieces.length - 1], { ...(tail && { tail }), ...(fadeOut && { fadeOut }) });
    return pieces;
  });
  // Ami eddig a fő felvétel olyan pillanatához kötődött, ami már nem látszik, az a második kameráéhoz kötődik.
  const seen = (sourceId: string, time: number) => clips.some((c) => c.sourceId === sourceId && time >= c.in - 1e-3 && time < c.out - 1e-3);
  const moved = moveSpots(project, ({ sourceId, time }) => (sourceId === main && !seen(main, time) && seen(id, time + offset) ? { sourceId: id, time: time + offset } : null));
  const own = project.dubs[main];
  const { transcript } = project;
  const others = { words: transcript.words.filter((w) => w.sourceId !== id), heard: transcript.heard.filter((h) => h.sourceId !== id) };
  return {
    ...moved, clips,
    dubs: { ...project.dubs, [id]: { mediaId: own?.mediaId ?? main, offset: (own?.offset ?? 0) - offset, camera: { of: main, offset } } },
    transcript: copyWords(others, main, -offset, duration - offset, id, offset),
  };
}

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
