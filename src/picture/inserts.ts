import type { InsertPlace, InsertSpot } from '../model/inserts';

type Context = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

/** Bármi, amiből kép rajzolható: dekódolt kocka, fotó vagy a lejátszó videója. */
export interface Picture {
  width: number;
  height: number;
  draw(context: Context, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number): void;
}

export const asPicture = (image: CanvasImageSource, width: number, height: number): Picture => ({
  width, height, draw: (context, ...box) => context.drawImage(image, ...box),
});

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Ami elfér a képen, az ne lógjon ki belőle; ami nem, az középen legyen. */
export const within = (start: number, length: number, room: number) => (length > room ? (room - length) / 2 : Math.min(room - length, Math.max(0, start)));

const even = (n: number) => Math.round(n / 2) * 2;

/** Hová kerül a bevágott kép. A méretek párosak, mert a videó színei kétképpontos rácson vannak. */
export function insertBox(place: InsertPlace, picture: { width: number; height: number }, width: number, height: number, spot?: InsertSpot): Box {
  if (place === 'full') return { x: 0, y: 0, width: even(width), height: even(height) };
  const portrait = height > width;
  if (place === 'free' && spot) {
    // Álló képen ugyanaz a bevágás nagyobb részt kap, különben olvashatatlanul kicsi lenne.
    const wide = Math.min(1, spot.size * (portrait ? 1.4 : 1)) * width;
    const scale = Math.min(wide / picture.width, height / picture.height);
    const [w, h] = [even(picture.width * scale), even(picture.height * scale)];
    return { x: even(within(spot.x * width - w / 2, w, width)), y: even(within(spot.y * height - h / 2, h, height)), width: w, height: h };
  }
  const scale = Math.min((width * (portrait ? 0.44 : 0.32)) / picture.width, (height * (portrait ? 0.3 : 0.42)) / picture.height);
  const [w, h] = [even(picture.width * scale), even(picture.height * scale)];
  const margin = Math.min(width, height) * 0.045;
  // Álló videónál a Shorts gombjai az alsó negyedet takarják.
  const below = portrait ? height * 0.27 : margin;
  return {
    x: even(place.endsWith('left') ? margin : width - margin - w),
    y: even(place.startsWith('top') ? margin : height - below - h),
    width: w, height: h,
  };
}

/** A logó a sarokban, a saját arányában; kicsi, hogy ne zavarjon. */
export function logoBox(place: InsertPlace, size: number, picture: { width: number; height: number }, width: number, height: number): Box {
  const unit = Math.min(width, height);
  const scale = Math.min((unit * size) / picture.width, (unit * size) / picture.height);
  const [w, h] = [picture.width * scale, picture.height * scale];
  const margin = unit * 0.045;
  const below = height > width ? height * 0.27 : margin;
  return { x: place.endsWith('left') ? margin : width - margin - w, y: place.startsWith('top') ? margin : height - below - h, width: w, height: h };
}

/** Egy felvétel teljes kockája, arányosan, ahogy a videóban is áll. */
export function paintWhole(context: Context, picture: Picture, width: number, height: number) {
  const scale = Math.min(width / picture.width, height / picture.height);
  const [w, h] = [picture.width * scale, picture.height * scale];
  picture.draw(context, 0, 0, picture.width, picture.height, (width - w) / 2, (height - h) / 2, w, h);
}

/** Ennyit nő egy fotó, amíg látszik: mozgás nélkül megdermedne a videó. */
const DRIFT = 0.08;
/** Ha kitöltéskor ennél kevesebb maradna a képből, inkább egészben mutatjuk, elmosott háttéren. */
const ENOUGH = 0.7;

function cover(context: Context, picture: Picture, { x, y, width, height }: Box, zoom = 1) {
  const scale = Math.max(width / picture.width, height / picture.height) * zoom;
  const [sw, sh] = [width / scale, height / scale];
  picture.draw(context, (picture.width - sw) / 2, (picture.height - sh) / 2, sw, sh, x, y, width, height);
}

/** `drift`: fotónál 0–1, hol tart a lassú közelítés; videónál null. */
export function paintInsert(context: Context, picture: Picture, place: InsertPlace, box: Box, drift: number | null) {
  const { x, y, width, height } = box;
  const zoom = 1 + (drift ?? 0) * DRIFT;
  context.save();
  context.imageSmoothingQuality = 'high';
  context.beginPath();
  if (place === 'full') context.rect(x, y, width, height);
  else context.roundRect(x, y, width, height, Math.min(width, height) * 0.06);
  context.clip();

  const fill = Math.max(width / picture.width, height / picture.height);
  const fit = Math.min(width / picture.width, height / picture.height);
  if (place !== 'full' || (fit / fill) >= ENOUGH) {
    cover(context, picture, box, zoom);
  } else {
    // Apróra kicsinyítve és visszanagyítva elmosódik; ez minden böngészőben megy, a szűrők nem.
    const small = new OffscreenCanvas(24, Math.max(2, Math.round((24 * height) / width)));
    const blur = small.getContext('2d')!;
    cover(blur, picture, { x: 0, y: 0, width: small.width, height: small.height }, 1.1);
    // Két lépésben nagyítva lágy, egy lépésben kockás lenne.
    const middle = new OffscreenCanvas(small.width * 5, small.height * 5);
    const soft = middle.getContext('2d')!;
    soft.imageSmoothingQuality = 'high';
    soft.drawImage(small, 0, 0, middle.width, middle.height);
    context.drawImage(middle, x, y, width, height);
    context.fillStyle = 'rgb(13 21 27 / 0.35)';
    context.fillRect(x, y, width, height);
    const [w, h] = [picture.width * fit * zoom, picture.height * fit * zoom];
    picture.draw(context, 0, 0, picture.width, picture.height, x + (width - w) / 2, y + (height - h) / 2, w, h);
  }
  context.restore();
  if (place !== 'full') {
    const line = Math.max(1.5, Math.min(width, height) * 0.014);
    context.strokeStyle = '#fff';
    context.lineWidth = line;
    context.beginPath();
    context.roundRect(x + line / 2, y + line / 2, width - line, height - line, Math.min(width, height) * 0.06);
    context.stroke();
  }
}

/** A legnagyobb fotó, amivel dolgozunk; a telefonok 50 megapixeles képeiből ennél több úgysem látszana. */
const LARGEST = 3840;

/** Fotó beolvasása, a telefon által beírt forgatással együtt. */
export async function readPhoto(file: Blob): Promise<Picture & { close(): void }> {
  let bitmap = await createImageBitmap(file);
  const scale = LARGEST / Math.max(bitmap.width, bitmap.height);
  if (scale < 1) {
    const smaller = await createImageBitmap(bitmap, { resizeWidth: Math.round(bitmap.width * scale), resizeHeight: Math.round(bitmap.height * scale), resizeQuality: 'high' });
    bitmap.close();
    bitmap = smaller;
  }
  return { ...asPicture(bitmap, bitmap.width, bitmap.height), close: () => bitmap.close() };
}
