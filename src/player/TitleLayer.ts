import type { PlacedTitle } from '../model/titles';
import { drawTitles, loadTitleFonts, paintTitle, type TitleImage } from '../picture/titles';

/** A címek a lejátszó képe fölött, ugyanazzal a rajzolással, mint a kész videóban. */
export class TitleLayer {
  private placed: readonly PlacedTitle[] = [];
  private images: { from: number; to: number; still: boolean; image: TitleImage }[] = [];
  private ratio = 16 / 9;
  private time = 0;
  private empty = true;
  private readonly context: CanvasRenderingContext2D;
  private readonly resize = new ResizeObserver(() => this.layout());

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.context = canvas.getContext('2d')!;
    this.resize.observe(canvas.parentElement!);
  }

  set(placed: readonly PlacedTitle[], ratio: number) {
    this.placed = placed;
    this.ratio = ratio;
    this.layout();
    // Első használatkor a betűk még tölthetnek.
    void loadTitleFonts(placed.map(({ title }) => title)).then(() => { if (this.placed === placed) this.layout(); });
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
    this.images = this.placed.map(({ from, to, title }) => ({ from, to, still: title.style === 'caption', image: paintTitle(title, this.canvas.width, this.canvas.height) }));
    this.empty = false;
    this.draw(this.time);
  }

  draw(time: number) {
    this.time = time;
    const visible = this.images.some(({ from, to }) => time >= from && time < to);
    if (!visible && this.empty) return;
    this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
    drawTitles(this.context, this.images, time, this.canvas.width, this.canvas.height);
    this.empty = !visible;
  }

  destroy() {
    this.resize.disconnect();
  }
}
