import type { PlacedCover } from '../model/covers';
import { ghostMotion, type Ghost } from '../model/dissolves';
import type { PlacedInsert } from '../model/inserts';
import type { Logo } from '../model/logo';
import type { Grow, PlacedTitle, Still, TrackSpot } from '../model/titles';
import type { Source } from '../model/types';
import { drawBar, type ProgressBar } from '../picture/bar';
import { drawWave } from '../picture/wave';
import { drawView } from '../picture/view';
import { focusView, type PlacedMove } from '../model/focus';
import type { SoundWave } from '../model/wave';
import { coverCanvas, coversAt } from '../picture/covers';
import { asPicture, insertBox, logoBox, paintInsert, paintWhole, readPhoto, type Picture } from '../picture/inserts';
import { drawTitles, loadTitleFonts, paintPlaced, type TitleImage } from '../picture/titles';

/** Ennél lassabban a böngészők nem játszanak le videót. */
const SLOWEST = 0.0625;
/** Ennyivel a megjelenése előtt kezdjük betölteni a bevágott képet. */
const AHEAD = 2;

/** Egy bevágott videó vagy fotó a lejátszóban. Csak addig él, amíg a közelében járunk: telefonon kevés a dekódoló. */
interface Playing {
  from: number;
  to: number;
  /** A videónak ez a pontja látszik a `from` pillanatban. */
  start: number;
  speed: number;
  sound: boolean;
}

class Insertion {
  private photo: (Picture & { close(): void }) | null = null;
  private readonly video: HTMLVideoElement | null = null;
  private closed = false;

  constructor(readonly source: Source, readonly placed: Playing, onReady: () => void) {
    if (source.still) {
      void readPhoto(source.file).then((photo) => {
        if (this.closed) return photo.close();
        this.photo = photo;
        onReady();
      }, () => {});
      return;
    }
    const video = document.createElement('video');
    Object.assign(video, { muted: !placed.sound, playsInline: true, preload: 'auto', src: source.url });
    if (!this.frozen) video.defaultPlaybackRate = video.playbackRate = placed.speed;
    video.addEventListener('seeked', onReady);
    video.addEventListener('loadeddata', onReady);
    this.video = video;
  }

  /** Álló kép: a böngésző ilyen lassú lejátszást el sem fogad, elég a helyére állítani. */
  private get frozen() {
    return this.placed.speed < SLOWEST;
  }

  /** A videó a helyére áll; lejátszáskor együtt megy a többivel. */
  follow(time: number, playing: boolean) {
    const { video, placed } = this;
    if (!video || video.readyState < 1) return;
    const active = time >= placed.from && time < placed.to;
    const wanted = Math.max(0, placed.start + Math.max(0, time - placed.from) * placed.speed);
    if (playing && active && !this.frozen && wanted < video.duration) {
      if (video.paused) video.play().catch(() => {});
      if (!video.seeking && Math.abs(video.currentTime - wanted) > 0.25) video.currentTime = wanted;
    } else {
      if (!video.paused) video.pause();
      if (!video.seeking && Math.abs(video.currentTime - wanted) > 0.02) video.currentTime = Math.min(wanted, video.duration);
    }
  }

  get picture(): Picture | null {
    if (this.photo) return this.photo;
    const { video } = this;
    return video && video.readyState >= 2 ? asPicture(video, video.videoWidth, video.videoHeight) : null;
  }

  close() {
    this.closed = true;
    this.photo?.close();
    if (this.video) {
      this.video.pause();
      this.video.removeAttribute('src');
      this.video.load();
    }
  }
}

export interface StageContent {
  titles: readonly PlacedTitle[];
  inserts: readonly PlacedInsert[];
  ghosts?: readonly Ghost[];
  covers?: readonly PlacedCover[];
  logo?: { from: number; to: number; logo: Logo } | null;
  /** Haladásjelző csík a [from, to) részhez. */
  bar?: (ProgressBar & { from: number; to: number }) | null;
  /** Mozgó hanghullám, a teljes videó hangerejével. */
  wave?: { look: SoundWave; levels: Uint8Array } | null;
  /** Közelítések: az átúszó képet is velük együtt kell mozgatni. */
  moves?: readonly PlacedMove[];
  sources: ReadonlyMap<string, Source>;
}

/** Minden, ami a lejátszó képe fölé kerül: bevágott képek és címek, ugyanazzal a rajzolással, mint a kész videóban. */
export class StageLayer {
  private content: StageContent = { titles: [], inserts: [], sources: new Map() };
  private images: { from: number; to: number; still: Still; pop?: boolean; grow?: Grow; track?: TrackSpot[]; image: TitleImage }[] = [];
  private readonly live = new Map<string, Insertion>();
  private ratio = 16 / 9;
  private time = 0;
  private playing = false;
  private empty = true;
  private readonly context: CanvasRenderingContext2D;
  private readonly resize = new ResizeObserver(() => this.layout());

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.context = canvas.getContext('2d')!;
    this.resize.observe(canvas.parentElement!);
  }

  set(content: StageContent, ratio: number) {
    this.content = content;
    this.ratio = ratio;
    const wanted = new Map(this.films().map((film) => [film.id, film]));
    for (const [id, { placed }] of this.live) {
      const now = wanted.get(id);
      const same = now && (['from', 'to', 'start', 'speed', 'sound'] as const).every((key) => now[key] === placed[key]);
      if (!same) this.drop(id);
    }
    this.layout();
    // Első használatkor a betűk még tölthetnek.
    void loadTitleFonts(content.titles.map(({ title }) => title)).then(() => { if (this.content === content) this.layout(); });
  }

  /** Minden, aminek saját képe van: bevágások, átúszások és a logó. */
  private films(): (Playing & { id: string; mediaId: string })[] {
    const { inserts, ghosts = [], logo } = this.content;
    return [
      ...inserts.map(({ from, to, part, speed = 1, insert: { id, mediaId, start, sound } }) => ({ id: part ?? id, mediaId, from, to, start, sound, speed })),
      ...ghosts.flatMap((g) => (g.sourceId ? [{ id: `átúszás ${g.from}`, mediaId: g.sourceId, from: g.from, to: g.to, start: g.start, speed: g.speed, sound: false }] : [])),
      ...(logo ? [{ id: `logó ${logo.logo.mediaId}`, mediaId: logo.logo.mediaId, from: logo.from, to: logo.to, start: 0, speed: 1, sound: false }] : []),
    ];
  }

  private drop(id: string) {
    this.live.get(id)?.close();
    this.live.delete(id);
  }

  /** A vászon pontosan a videó képét fedi, a fekete sávokat nem. */
  private layout() {
    const { clientWidth, clientHeight } = this.canvas.parentElement!;
    if (!clientWidth || !clientHeight) return;
    const width = Math.min(clientWidth, clientHeight * this.ratio);
    const height = width / this.ratio;
    Object.assign(this.canvas.style, {
      width: `${width}px`, height: `${height}px`, left: `${(clientWidth - width) / 2}px`, top: `${(clientHeight - height) / 2}px`,
    });
    const scale = Math.min(2, devicePixelRatio || 1);
    this.canvas.width = Math.max(2, Math.round((width * scale) / 2) * 2);
    this.canvas.height = Math.max(2, Math.round((height * scale) / 2) * 2);
    this.images = this.content.titles.flatMap((item) => paintPlaced(item, this.canvas.width, this.canvas.height));
    this.empty = false;
    this.draw(this.time, this.playing);
  }

  draw(time: number, playing = false) {
    this.time = time;
    this.playing = playing;
    const { sources } = this.content;
    for (const { id, mediaId, ...placed } of this.films()) {
      const near = time > placed.from - AHEAD && time < placed.to + 0.5;
      const source = sources.get(mediaId);
      if (near && source && !this.live.has(id)) this.live.set(id, new Insertion(source, placed, () => this.paint()));
      else if (!near && this.live.has(id)) this.drop(id);
    }
    this.live.forEach((item) => item.follow(time, playing));
    this.paint();
  }

  private paint() {
    const { time, context, canvas: { width, height } } = this;
    const active = (item: { from: number; to: number }) => time >= item.from && time < item.to;
    const { inserts, ghosts = [], covers = [], logo, bar, wave, moves = [] } = this.content;
    const shown = inserts.filter(active);
    const ghost = ghosts.find(active);
    const marked = logo && active(logo) ? logo.logo : null;
    const visible = shown.length > 0 || bar || wave || ghost || marked || this.images.some(({ from, to }) => time >= from && time < to);
    if (!visible && this.empty) return;
    context.clearRect(0, 0, width, height);
    if (ghost) {
      const paper = new OffscreenCanvas(width, height).getContext('2d')!;
      paper.fillRect(0, 0, width, height);
      const picture = this.live.get(`átúszás ${ghost.from}`)?.picture;
      if (picture) {
        paintWhole(paper, picture, width, height);
        coverCanvas(paper, coversAt(covers, ghost.coverAt, width, height));
      }
      if (picture || !ghost.sourceId) {
        const { alpha, ghost: { x, scale } } = ghostMotion(ghost, time);
        const near = focusView(moves, time);
        const moved = new OffscreenCanvas(width, height);
        drawView(moved.getContext('2d', { alpha: false })!, paper.canvas, near, width, height);
        context.globalAlpha = alpha;
        context.drawImage(moved, x * width + (width * (1 - scale)) / 2, (height * (1 - scale)) / 2, width * scale, height * scale);
        context.globalAlpha = 1;
      }
    }
    for (const { from, to, insert, part } of shown) {
      const item = this.live.get(part ?? insert.id);
      const picture = item?.picture;
      if (picture) paintInsert(context, picture, insert.place, insertBox(insert.place, picture, width, height, insert.spot), item.source.still ? (time - from) / (to - from) : null);
    }
    const emblem = marked && this.live.get(`logó ${marked.mediaId}`)?.picture;
    if (marked && emblem) {
      const box = logoBox(marked.place, marked.size, emblem, width, height);
      context.globalAlpha = marked.opacity;
      emblem.draw(context, 0, 0, emblem.width, emblem.height, box.x, box.y, box.width, box.height);
      context.globalAlpha = 1;
    }
    if (wave) drawWave(context, wave.look, wave.levels, time, width, height);
    drawTitles(context, this.images, time, width, height);
    if (bar) drawBar(context, bar, (time - bar.from) / Math.max(0.1, bar.to - bar.from), width, height);
    this.empty = !visible;
  }

  destroy() {
    this.resize.disconnect();
    for (const id of [...this.live.keys()]) this.drop(id);
  }
}
