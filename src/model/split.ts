/** Hogyan osztozik a képen a két–négy videó. A `slider` ugyanannak a képnek két változatát mutatja, mozgó határral. */
export type SplitLayout = 'side' | 'stack' | 'three' | 'four' | 'slider';

export const LAYOUTS: { id: SplitLayout; name: string; cells: number }[] = [
  { id: 'side', name: 'Egymás mellett', cells: 2 },
  { id: 'stack', name: 'Egymás alatt', cells: 2 },
  { id: 'three', name: 'Három kép', cells: 3 },
  { id: 'four', name: 'Négy kép', cells: 4 },
  { id: 'slider', name: 'Előtte-utána', cells: 2 },
];

export interface Cell { x: number; y: number; width: number; height: number }

/** A képek közti vonal, a kisebbik oldal arányában. */
const GAP = 0.008;

/** Az egyes képek helye, képpontban; az első a saját videó. */
export function splitCells(layout: SplitLayout, width: number, height: number): Cell[] {
  const gap = Math.max(2, Math.round((Math.min(width, height) * GAP) / 2) * 2);
  const [w, h] = [(width - gap) / 2, (height - gap) / 2];
  const [x, y] = [w + gap, h + gap];
  if (layout === 'side') return [{ x: 0, y: 0, width: w, height }, { x, y: 0, width: w, height }];
  if (layout === 'stack') return [{ x: 0, y: 0, width, height: h }, { x: 0, y, width, height: h }];
  if (layout === 'four') return [{ x: 0, y: 0, width: w, height: h }, { x, y: 0, width: w, height: h }, { x: 0, y, width: w, height: h }, { x, y, width: w, height: h }];
  if (layout === 'three') {
    // Álló képnél a saját videó felül van, fekvőnél balra.
    return height > width
      ? [{ x: 0, y: 0, width, height: h }, { x: 0, y, width: w, height: h }, { x, y, width: w, height: h }]
      : [{ x: 0, y: 0, width: w, height }, { x, y: 0, width: w, height: h }, { x, y, width: w, height: h }];
  }
  return [{ x: 0, y: 0, width, height }, { x: 0, y: 0, width, height }];
}

/** A csúszka helye (0–1) a darab elejétől számolva: lassan végigmegy, megáll a végein, és vissza. */
export function sliderAt(time: number, length: number): number {
  const lap = Math.min(8, Math.max(2, length));
  const t = (((time % lap) + lap) % lap) / lap;
  const ease = (x: number) => x * x * (3 - 2 * x);
  const phase = t < 0.1 ? 0 : t < 0.45 ? ease((t - 0.1) / 0.35) : t < 0.55 ? 1 : t < 0.9 ? 1 - ease((t - 0.55) / 0.35) : 0;
  return 0.9 - 0.8 * phase;
}

/** A kép középső része, ami kitölti a helyét. */
export function coverBox(picture: { width: number; height: number }, { width, height }: Pick<Cell, 'width' | 'height'>): Cell {
  const scale = Math.max(width / picture.width, height / picture.height);
  const [w, h] = [width / scale, height / scale];
  return { x: (picture.width - w) / 2, y: (picture.height - h) / 2, width: w, height: h };
}
