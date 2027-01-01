import type { SplitLayout } from '../model/split';
import { asPicture, readPhoto, type Picture } from '../picture/inserts';
import { drawSplit } from '../picture/split';
import { Film } from './reel';

/** Osztott képernyő: a darab mellé kerülő képek. */
export interface SplitJob {
  layout: SplitLayout;
  cells: { file: File; still: boolean; start: number }[];
}

/** Az osztott kép kockái; a saját videó kockáját kívülről kapja. */
export class SplitReel {
  private readonly films = new Map<number, Film>();
  private readonly photos = new Map<number, Picture & { close(): void }>();

  constructor(private readonly job: SplitJob, private readonly length: number) {}

  async draw(context: OffscreenCanvasRenderingContext2D, own: OffscreenCanvas, time: number, width: number, height: number) {
    const others: (Picture | null)[] = [];
    for (const [i, { file, still, start }] of this.job.cells.entries()) {
      if (still) {
        let photo = this.photos.get(i);
        if (!photo) this.photos.set(i, photo = await readPhoto(file));
        others.push(photo);
      } else {
        let film = this.films.get(i);
        if (!film) this.films.set(i, film = new Film(file));
        others.push(await film.at(start + time));
      }
    }
    drawSplit(context, this.job.layout, [asPicture(own, own.width, own.height), ...others], time, this.length, width, height);
  }

  async close() {
    for (const film of this.films.values()) await film.close();
    this.photos.forEach((photo) => photo.close());
  }
}
