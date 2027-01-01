import type { PlacedInsert } from '../model/inserts';
import type { PlacedTitle } from '../model/titles';
import type { Source } from '../model/types';
import { asPicture, insertBox, paintInsert, readPhoto, type Picture } from '../picture/inserts';
import { drawTitles, loadTitleFonts, paintTitle, type TitleImage } from '../picture/titles';

/** Ennyivel a megjelenése előtt kezdjük betölteni a bevágott képet. */
const AHEAD = 2;

/** Egy bevágott videó vagy fotó a lejátszóban. Csak addig él, amíg a közelében járunk: telefonon kevés a dekódoló. */
class Insertion {
  private photo: (Picture & { close(): void }) | null = null;
  private readonly video: HTMLVideoElement | null = null;
  private closed = false;

  constructor(readonly source: Source, readonly placed: PlacedInsert, onReady: () => void) {
    if (source.still) {
      void readPhoto(source.file).then((photo) => {
        if (this.closed) return photo.close();
        this.photo = photo;
        onReady();
      }, () => {});
      return;
    }
    const video = document.createElement('video');
    Object.assign(video, { muted: !placed.insert.sound, playsInline: true, preload: 'auto', src: source.url });
    video.addEventListener('seeked', onReady);
    video.addEventListener('loadeddata', onReady);
    this.video = video;
  }

  /** A videó a helyére áll; lejátszáskor együtt megy a többivel. */
  follow(time: number, playing: boolean) {
    const { video, placed } = this;
    if (!video || video.readyState < 1) return;
    const active = time >= placed.from && time < placed.to;
    const wanted = placed.insert.start + Math.max(0, time - placed.from);
    if (playing && active && wanted < video.duration) {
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
  sources: ReadonlyMap<string, Source>;
}

/** Minden, ami a lejátszó képe fölé kerül: bevágott képek és címek, ugyanazzal a rajzolással, mint a kész videóban. */
export class StageLayer {
  private content: StageContent = { titles: [], inserts: [], sources: new Map() };
  private images: { from: number; to: number; still: boolean; image: TitleImage }[] = [];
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
    for (const [id, item] of this.live) {
      const now = content.inserts.find((p) => p.insert.id === id);
      const same = now && now.from === item.placed.from && now.to === item.placed.to && now.insert === item.placed.insert;
      if (!same) this.drop(id);
    }
    this.layout();
    // Első használatkor a betűk még tölthetnek.
    void loadTitleFonts(content.titles.map(({ title }) => title)).then(() => { if (this.content === content) this.layout(); });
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
    this.images = this.content.titles.map(({ from, to, title }) => ({ from, to, still: title.style === 'caption', image: paintTitle(title, this.canvas.width, this.canvas.height) }));
    this.empty = false;
    this.draw(this.time, this.playing);
  }

  draw(time: number, playing = false) {
    this.time = time;
    this.playing = playing;
    const { inserts, sources } = this.content;
    for (const placed of inserts) {
      const { id, mediaId } = placed.insert;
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
    const shown = this.content.inserts.filter(({ from, to }) => time >= from && time < to);
    const visible = shown.length > 0 || this.images.some(({ from, to }) => time >= from && time < to);
    if (!visible && this.empty) return;
    context.clearRect(0, 0, width, height);
    for (const { from, to, insert } of shown) {
      const item = this.live.get(insert.id);
      const picture = item?.picture;
      if (picture) paintInsert(context, picture, insert.place, insertBox(insert.place, picture, width, height), item.source.still ? (time - from) / (to - from) : null);
    }
    drawTitles(context, this.images, time, width, height);
    this.empty = !visible;
  }

  destroy() {
    this.resize.disconnect();
    for (const id of [...this.live.keys()]) this.drop(id);
  }
}
