import { VideoSampleSink, type Input, type VideoSample } from 'mediabunny';
import { openMedia } from '../media/open';
import type { InsertPlace } from '../model/inserts';
import { insertBox, paintInsert, readPhoto, type Box, type Picture } from '../picture/inserts';
import type { TitleRaster } from '../picture/titles';

/** Bevágott videó vagy fotó a mentéshez. */
export interface InsertJob {
  from: number;
  to: number;
  place: InsertPlace;
  file: File;
  still: boolean;
  /** A bevágott videó innen indul. */
  start: number;
}

/** Egy bevágott videó kockái, sorban előre olvasva. */
class Film {
  private frames: AsyncGenerator<VideoSample, void, unknown> | null = null;
  private current: VideoSample | null = null;
  private next: VideoSample | null = null;
  private input: Input | null = null;
  private sink: VideoSampleSink | null = null;
  private last = -Infinity;

  constructor(private readonly file: File) {}

  async at(time: number): Promise<Picture | null> {
    if (!this.sink) {
      const { input, video } = await openMedia(this.file);
      if (!(await video.canDecode())) throw new Error('Az egyik bevágott videót ez a böngésző nem tudja kicsomagolni.');
      this.input = input;
      this.sink = new VideoSampleSink(video);
    }
    if (!this.frames || time < this.last - 1e-3 || time > this.last + 2) {
      await this.rewind();
      this.frames = this.sink.samples(Math.max(0, time)) as AsyncGenerator<VideoSample, void, unknown>;
      this.next = (await this.frames.next()).value ?? null;
    }
    this.last = time;
    while (this.next && (!this.current || this.next.timestamp <= time + 1e-3)) {
      this.current?.close();
      this.current = this.next;
      this.next = (await this.frames!.next()).value ?? null;
    }
    const sample = this.current; // a videó végén az utolsó kocka marad kint
    return sample && { width: sample.displayWidth, height: sample.displayHeight, draw: (context, ...box) => sample.draw(context, ...box) };
  }

  private async rewind() {
    await this.frames?.return();
    this.current?.close();
    this.next?.close();
    this.frames = this.current = this.next = null;
  }

  async close() {
    await this.rewind();
    this.input?.dispose();
  }
}

/** A videó fölé kerülő képek, pillanatról pillanatra. */
export class InsertReel {
  private readonly films = new Map<InsertJob, Film>();
  private readonly photos = new Map<InsertJob, Picture & { close(): void }>();
  private paper: OffscreenCanvasRenderingContext2D | null = null;

  constructor(private readonly items: readonly InsertJob[]) {}

  private async shown(time: number): Promise<{ item: InsertJob; picture: Picture; drift: number | null }[]> {
    const out = [];
    for (const item of this.items) {
      if (time < item.from || time >= item.to) {
        // Ami már lement, annak a memóriája és a dekódolója felszabadulhat.
        if (time >= item.to + 1) await this.drop(item);
        continue;
      }
      if (item.still) {
        let photo = this.photos.get(item);
        if (!photo) this.photos.set(item, photo = await readPhoto(item.file));
        out.push({ item, picture: photo, drift: (time - item.from) / (item.to - item.from) });
      } else {
        let film = this.films.get(item);
        if (!film) this.films.set(item, film = new Film(item.file));
        const picture = await film.at(item.start + time - item.from);
        if (picture) out.push({ item, picture, drift: null });
      }
    }
    return out;
  }

  /** Közvetlenül a kész képre rajzol. */
  async draw(context: OffscreenCanvasRenderingContext2D, time: number, width: number, height: number) {
    for (const { item, picture, drift } of await this.shown(time)) {
      paintInsert(context, picture, item.place, insertBox(item.place, picture, width, height), drift);
    }
  }

  /** Képpontokként, hogy a videó saját színformátumába lehessen írni. */
  async rasters(time: number, width: number, height: number): Promise<TitleRaster[]> {
    return (await this.shown(time)).map(({ item, picture, drift }) => {
      const box: Box = insertBox(item.place, picture, width, height);
      if (!this.paper || this.paper.canvas.width !== box.width || this.paper.canvas.height !== box.height) {
        this.paper = new OffscreenCanvas(box.width, box.height).getContext('2d', { willReadFrequently: true })!;
      }
      const paper = this.paper;
      paper.clearRect(0, 0, box.width, box.height);
      paintInsert(paper, picture, item.place, { ...box, x: 0, y: 0 }, drift);
      const { data } = paper.getImageData(0, 0, box.width, box.height);
      return { from: -Infinity, to: Infinity, still: true, ...box, data: data as Uint8ClampedArray<ArrayBuffer> };
    });
  }

  private async drop(item: InsertJob) {
    await this.films.get(item)?.close();
    this.films.delete(item);
    this.photos.get(item)?.close();
    this.photos.delete(item);
  }

  async close() {
    for (const item of this.items) await this.drop(item);
  }
}
