import { VideoSampleSink, type Input, type VideoSample } from 'mediabunny';
import { openMedia } from '../media/open';
import type { PlacedCover } from '../model/covers';
import { ghostMotion, isMoving, type Ghost, type GhostMotion, type Shift } from '../model/dissolves';
import type { InsertPlace, InsertSpot } from '../model/inserts';
import type { Logo } from '../model/logo';
import { coverCanvas, coversAt } from '../picture/covers';
import { hdrPainter, type HdrPainter } from '../picture/hdr';
import { asPicture, insertBox, logoBox, paintInsert, paintWhole, readPhoto, type Box, type Picture } from '../picture/inserts';
import type { TitleRaster } from '../picture/titles';

/** Bevágott videó vagy fotó a mentéshez. */
export interface InsertJob {
  from: number;
  to: number;
  place: InsertPlace;
  spot?: InsertSpot;
  file: File;
  still: boolean;
  /** A bevágott videó innen indul. */
  start: number;
  speed?: number;
  /** Ugyanannak a videónak a darabjai: elég egyszer megnyitni. */
  group?: string;
  /** Logóként: keret nélkül, kicsiben. */
  logo?: Pick<Logo, 'size' | 'opacity'>;
}

/** Átúszás a mentéshez. */
export interface GhostJob extends Ghost {
  file: File | null;
  /** Mozgó átmenetnél az alatta menő felvétel fájlja, a gyors mentéshez. */
  baseFile?: File;
}

/** Egy bevágott videó kockái, sorban előre olvasva. */
export class Film {
  private frames: AsyncGenerator<VideoSample, void, unknown> | null = null;
  private current: VideoSample | null = null;
  private next: VideoSample | null = null;
  private input: Input | null = null;
  private sink: VideoSampleSink | null = null;
  private last = -Infinity;
  private lift: HdrPainter | null = null;
  /** HDR-felvételnél a javított kocka. */
  private paper: OffscreenCanvasRenderingContext2D | null = null;
  private lifted: VideoSample | null = null;

  constructor(private readonly file: File) {}

  async at(wanted: number): Promise<Picture | null> {
    const time = Math.max(0, wanted); // a felvétel eleje előtt az első kocka áll
    if (!this.sink) {
      const { input, video } = await openMedia(this.file);
      if (!(await video.canDecode())) throw new Error('Az egyik bevágott videót ez a böngésző nem tudja kicsomagolni.');
      this.input = input;
      this.sink = new VideoSampleSink(video);
      this.lift = await hdrPainter(video);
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
    if (sample && this.lift) {
      const { displayWidth: w, displayHeight: h } = sample;
      if (this.paper?.canvas.width !== w || this.paper.canvas.height !== h) this.paper = new OffscreenCanvas(w, h).getContext('2d', { alpha: false })!;
      if (this.lifted !== sample) {
        sample.draw(this.paper, 0, 0, w, h);
        this.lift.apply(this.paper);
        this.lifted = sample;
      }
      return asPicture(this.paper.canvas, w, h);
    }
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
    this.lift?.close();
    this.input?.dispose();
  }
}

/** A videó fölé kerülő képek, pillanatról pillanatra. */
export class InsertReel {
  private readonly films = new Map<InsertJob | string, Film>();
  private readonly photos = new Map<InsertJob, Picture & { close(): void }>();
  private paper: OffscreenCanvasRenderingContext2D | null = null;

  constructor(private readonly items: readonly InsertJob[]) {}

  private async shown(time: number): Promise<{ item: InsertJob; picture: Picture; drift: number | null }[]> {
    const out = [];
    for (const item of this.items) {
      if (time < item.from || time >= item.to) {
        // Ami már lement, annak a memóriája és a dekódolója felszabadulhat.
        if (time >= item.to + 1 && !this.items.some((other) => other.group && other.group === item.group && time < other.to + 1)) await this.drop(item);
        continue;
      }
      if (item.still) {
        let photo = this.photos.get(item);
        if (!photo) this.photos.set(item, photo = await readPhoto(item.file));
        out.push({ item, picture: photo, drift: (time - item.from) / (item.to - item.from) });
      } else {
        const key = item.group ?? item;
        let film = this.films.get(key);
        if (!film) this.films.set(key, film = new Film(item.file));
        const picture = await film.at(item.start + (time - item.from) * (item.speed ?? 1));
        if (picture) out.push({ item, picture, drift: null });
      }
    }
    return out;
  }

  /** Közvetlenül a kész képre rajzol. */
  async draw(context: OffscreenCanvasRenderingContext2D, time: number, width: number, height: number) {
    for (const { item, picture, drift } of await this.shown(time)) {
      if (item.logo) {
        const box = logoBox(item.place, item.logo.size, picture, width, height);
        context.globalAlpha = item.logo.opacity;
        picture.draw(context, 0, 0, picture.width, picture.height, box.x, box.y, box.width, box.height);
        context.globalAlpha = 1;
      } else {
        paintInsert(context, picture, item.place, insertBox(item.place, picture, width, height, item.spot), drift);
      }
    }
  }

  /** Képpontokként, hogy a videó saját színformátumába lehessen írni. */
  async rasters(time: number, width: number, height: number): Promise<TitleRaster[]> {
    return (await this.shown(time)).map(({ item, picture, drift }) => {
      const box: Box = insertBox(item.place, picture, width, height, item.spot);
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
    const key = item.group ?? item;
    await this.films.get(key)?.close();
    this.films.delete(key);
    this.photos.get(item)?.close();
    this.photos.delete(item);
  }

  async close() {
    for (const item of this.items) await this.drop(item);
  }
}

const BLUR_STEPS = 9;
/** Eltolt, nagyított, és ha kell, oldalirányban elmosott kép. */
function drawShifted(context: OffscreenCanvasRenderingContext2D, image: OffscreenCanvas, { x, scale }: Shift, blur: number, alpha: number, width: number, height: number) {
  const steps = blur * width > 2 ? BLUR_STEPS : 1;
  for (let i = 0; i < steps; i++) {
    const offset = steps > 1 ? (i / (steps - 1) - 0.5) * blur * width : 0;
    // Egymásra rajzolva az n. réteg 1/n súllyal kerül fel: így minden példány egyformán számít.
    context.globalAlpha = alpha / (i + 1);
    context.drawImage(image, x * width + (width * (1 - scale)) / 2 + offset, (height * (1 - scale)) / 2, width * scale, height * scale);
  }
  context.globalAlpha = 1;
}

/** Ennyit tévedhet a kocka ideje a kerekítés miatt. */
const CLOSE = 1e-4;

/** Az átúszások derengő képei. A felvételhez tartoznak, tehát a közelítés és a kivágás előtt kerülnek a képre. */
export class GhostReel {
  private readonly films = new Map<GhostJob, Film>();
  private readonly bases = new Map<GhostJob, Film>();
  private paper: OffscreenCanvasRenderingContext2D | null = null;
  private under: OffscreenCanvasRenderingContext2D | null = null;

  constructor(private readonly items: readonly GhostJob[], private readonly covers: readonly PlacedCover[]) {}

  /** Az épp derengő kép teljes méretben; üres, ha most nincs átúszás. */
  private async shown(time: number, width: number, height: number): Promise<{ canvas: OffscreenCanvas; context: OffscreenCanvasRenderingContext2D; motion: GhostMotion; item: GhostJob } | null> {
    let found: GhostJob | null = null;
    for (const item of this.items) {
      // A kocka ideje kerekítve van: a vágásra eső kocka már az átmenet második fele, különben önmagával keveredne.
      if (time >= item.from - CLOSE && time < item.to - CLOSE) found = item;
      else if (time >= item.to - CLOSE) await this.drop(item);
    }
    if (!found) return null;
    if (!this.paper || this.paper.canvas.width !== width || this.paper.canvas.height !== height) {
      this.paper = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
    }
    const { paper: context } = this;
    context.fillStyle = '#000';
    context.fillRect(0, 0, width, height);
    if (found.file) {
      let film = this.films.get(found);
      if (!film) this.films.set(found, film = new Film(found.file));
      const picture = await film.at(found.start + (time - found.from) * found.speed);
      if (picture) paintWhole(context, picture, width, height);
      coverCanvas(context, coversAt(this.covers, found.coverAt, width, height));
    }
    return { canvas: context.canvas, context, motion: ghostMotion(found, time), item: found };
  }

  /** Üres lap az alsó képnek. */
  private sheet(width: number, height: number): OffscreenCanvasRenderingContext2D {
    if (this.under?.canvas.width !== width || this.under.canvas.height !== height) this.under = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
    this.under.fillStyle = '#000';
    this.under.fillRect(0, 0, width, height);
    return this.under;
  }

  /** `recolor` a másik felvétel kockáját a mostani színeihez igazítja, mert a kettőt utána együtt javítjuk. */
  async draw(target: OffscreenCanvasRenderingContext2D, time: number, width: number, height: number, recolor?: (canvas: OffscreenCanvas, sourceId: string) => OffscreenCanvas) {
    const ghost = await this.shown(time, width, height);
    if (!ghost) return;
    const { motion, item } = ghost;
    if (isMoving(item)) {
      const base = this.sheet(width, height);
      base.drawImage(target.canvas, 0, 0);
      target.fillStyle = '#000';
      target.fillRect(0, 0, width, height);
      drawShifted(target, base.canvas, motion.base, motion.blur, 1, width, height);
    }
    drawShifted(target, recolor && item.sourceId ? recolor(ghost.canvas, item.sourceId) : ghost.canvas, motion.ghost, motion.blur, motion.alpha, width, height);
  }

  async rasters(time: number, width: number, height: number): Promise<TitleRaster[]> {
    const ghost = await this.shown(time, width, height);
    if (!ghost) return [];
    const { motion, item } = ghost;
    if (isMoving(item) && item.baseFile) {
      // A mozgó átmenetnél az alsó kép is elmozdul, ezért a két felvételből együtt rakjuk össze a teljes kockát.
      let film = this.bases.get(item);
      if (!film) this.bases.set(item, film = new Film(item.baseFile));
      const picture = await film.at(item.base.start + (time - item.from) * item.base.speed);
      const clean = new OffscreenCanvas(width, height).getContext('2d')!;
      if (picture) paintWhole(clean, picture, width, height);
      coverCanvas(clean, coversAt(this.covers, time, width, height));
      const paper = this.sheet(width, height);
      drawShifted(paper, clean.canvas, motion.base, motion.blur, 1, width, height);
      drawShifted(paper, ghost.canvas, motion.ghost, motion.blur, motion.alpha, width, height);
      const { data } = paper.getImageData(0, 0, width, height);
      return [{ from: -Infinity, to: Infinity, still: true, x: 0, y: 0, width, height, data: data as Uint8ClampedArray<ArrayBuffer> }];
    }
    const { data } = ghost.context.getImageData(0, 0, width, height);
    return [{ from: -Infinity, to: Infinity, still: true, opacity: motion.alpha, x: 0, y: 0, width, height, data: data as Uint8ClampedArray<ArrayBuffer> }];
  }

  private async drop(item: GhostJob) {
    for (const films of [this.films, this.bases]) {
      await films.get(item)?.close();
      films.delete(item);
    }
  }

  async close() {
    for (const item of this.items) await this.drop(item);
  }
}
