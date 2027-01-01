import type { PlacedCover } from '../model/covers';
import { coversAt } from '../picture/covers';

/** Kitakarás a lejátszóban. Az elmosást a böngésző végzi a videó fölött, ezért lejátszás közben sem lassít. */
export class CoverLayer {
  private covers: readonly PlacedCover[] = [];
  private ratio = 16 / 9;
  private time = 0;
  private readonly spots: HTMLDivElement[] = [];
  private readonly resize = new ResizeObserver(() => this.draw(this.time));

  /** `root` a teljes lejátszót fedi; a ráközelítés ugyanúgy nagyítja, mint a videót. */
  constructor(private readonly root: HTMLElement) {
    this.resize.observe(root);
  }

  set(covers: readonly PlacedCover[], ratio: number) {
    this.covers = covers;
    this.ratio = ratio;
    this.draw(this.time);
  }

  draw(time: number, zoomed?: HTMLElement) {
    this.time = time;
    const { root } = this;
    if (zoomed) Object.assign(root.style, { transform: zoomed.style.transform, transformOrigin: zoomed.style.transformOrigin });
    const width = Math.min(root.clientWidth, root.clientHeight * this.ratio);
    const height = width / this.ratio;
    const [left, top] = [(root.clientWidth - width) / 2, (root.clientHeight - height) / 2];
    const areas = coversAt(this.covers, time, width, height);
    while (this.spots.length < areas.length) this.spots.push(root.appendChild(document.createElement('div')));
    this.spots.forEach((spot, i) => {
      const area = areas[i];
      spot.hidden = !area;
      if (!area) return;
      const blur = area.fill === 'blur' ? `blur(${Math.max(6, Math.max(area.width, area.height) / 9)}px)` : '';
      Object.assign(spot.style, {
        left: `${left + area.x}px`, top: `${top + area.y}px`, width: `${area.width}px`, height: `${area.height}px`,
        borderRadius: area.shape === 'round' ? '50%' : '0', background: blur ? '' : '#000', backdropFilter: blur, webkitBackdropFilter: blur,
      });
    });
  }

  destroy() {
    this.resize.disconnect();
    this.spots.forEach((spot) => spot.remove());
  }
}
