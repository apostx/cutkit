import { drawBackdrop, hasBars } from '../picture/fill';

/** Lejátszás közben ennyi ezredmásodpercenként elég frissíteni: elmosva úgysem látszik a különbség. */
const PACE = 90;

/** A más alakú darabok mögött a saját elmosott képük, fekete sávok helyett. */
export class BackdropLayer {
  on = false;
  private last = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {}

  draw(video: HTMLVideoElement, playing: boolean) {
    const { canvas } = this;
    // Rejtve magának a vászonnak nincs mérete, a keretnek van.
    const { clientWidth: width, clientHeight: height } = canvas.parentElement!;
    const { videoWidth, videoHeight } = video;
    const needed = this.on && videoWidth > 0 && height > 0 && hasBars(videoWidth / videoHeight, width, height);
    if (canvas.hidden === needed) canvas.hidden = !needed;
    if (!needed || video.readyState < 2) return;
    const now = performance.now();
    if (playing && now - this.last < PACE) return;
    this.last = now;
    const [w, h] = [160, Math.round((160 * height) / width)];
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    drawBackdrop(canvas.getContext('2d')!, video, { x: 0, y: 0, width: videoWidth, height: videoHeight }, w, h);
  }
}
