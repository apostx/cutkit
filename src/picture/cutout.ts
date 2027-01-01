import type { ThumbPerson } from '../model/thumbs';

export interface Mask {
  alpha: Uint8Array;
  width: number;
  height: number;
}

const paper = (width: number, height: number) => new OffscreenCanvas(width, height).getContext('2d')!;
const smooth = (low: number, high: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - low) / (high - low)));
  return t * t * (3 - 2 * t);
};

/** A maszk a kép méretében, kemény, de nem fogas széllel; fehér alak átlátszó alapon. */
function shapeOf({ alpha, width: w, height: h }: Mask, width: number, height: number): OffscreenCanvas {
  const small = paper(w, h);
  const image = small.createImageData(w, h);
  for (let i = 0; i < alpha.length; i++) image.data.set([255, 255, 255, alpha[i]], 4 * i);
  small.putImageData(image, 0, 0);
  const large = paper(width, height);
  large.imageSmoothingQuality = 'high';
  large.drawImage(small.canvas, 0, 0, width, height);
  const pixels = large.getImageData(0, 0, width, height);
  for (let i = 3; i < pixels.data.length; i += 4) pixels.data[i] = 255 * smooth(0.4, 0.62, pixels.data[i] / 255);
  large.putImageData(pixels, 0, 0);
  return large.canvas as OffscreenCanvas;
}

/** Az alak színes körvonala: az egyszínű sziluett körben eltolva. */
function outlineOf(shape: OffscreenCanvas, color: string, thick: number): OffscreenCanvas {
  const { width, height } = shape;
  const flat = paper(width, height);
  flat.drawImage(shape, 0, 0);
  flat.globalCompositeOperation = 'source-in';
  flat.fillStyle = color;
  flat.fillRect(0, 0, width, height);
  const out = paper(width, height);
  for (const radius of [thick, thick * 0.55]) for (let k = 0; k < 24; k++) out.drawImage(flat.canvas, radius * Math.cos((k / 24) * 2 * Math.PI), radius * Math.sin((k / 24) * 2 * Math.PI));
  return out.canvas as OffscreenCanvas;
}

/** A háttér az ember nélkül: elmosva (apróra kicsinyítve és vissza), sötétítve, vagy egy szín lágy fénnyel a közepén. */
function paintBack(context: OffscreenCanvasRenderingContext2D, picture: OffscreenCanvas, back: ThumbPerson['back'], width: number, height: number) {
  if (back === 'blur' || back === 'dark') {
    context.imageSmoothingQuality = 'high';
    if (back === 'blur') {
      let now: OffscreenCanvas = picture;
      for (const side of [320, 96, 40, 96, 320]) {
        const next = paper(side, Math.max(2, Math.round((side * height) / width)));
        next.imageSmoothingQuality = 'high';
        next.drawImage(now, 0, 0, next.canvas.width, next.canvas.height);
        now = next.canvas as OffscreenCanvas;
      }
      context.drawImage(now, 0, 0, width, height);
      context.fillStyle = 'rgb(13 21 27 / 0.18)';
    } else {
      context.drawImage(picture, 0, 0);
      context.fillStyle = 'rgb(13 21 27 / 0.6)';
    }
    context.fillRect(0, 0, width, height);
    return;
  }
  context.fillStyle = back;
  context.fillRect(0, 0, width, height);
  const light = context.createRadialGradient(width / 2, height * 0.45, 0, width / 2, height * 0.45, width * 0.62);
  light.addColorStop(0, 'rgb(255 255 255 / 0.28)');
  light.addColorStop(1, 'rgb(13 21 27 / 0.28)');
  context.fillStyle = light;
  context.fillRect(0, 0, width, height);
}

/** Az ember kivágva, körvonallal és ha kell, nagyobban, a választott háttér előtt. */
export function cutPerson(picture: OffscreenCanvas, mask: Mask, { back, outline, scale }: ThumbPerson): OffscreenCanvas {
  const { width, height } = picture;
  const shape = shapeOf(mask, width, height);
  const person = paper(width, height);
  person.drawImage(shape, 0, 0);
  person.globalCompositeOperation = 'source-in';
  person.drawImage(picture, 0, 0);

  const out = paper(width, height);
  paintBack(out, picture, back, width, height);
  // A nagyítás az ember közepe és a kép alja felől megy, így a válla nem emelkedik el az aljától.
  let [sum, across] = [0, 0];
  for (let y = 0; y < mask.height; y++) for (let x = 0; x < mask.width; x++) {
    const a = mask.alpha[y * mask.width + x];
    sum += a;
    across += a * x;
  }
  const middle = sum ? ((across / sum + 0.5) / mask.width) * width : width / 2;
  out.imageSmoothingQuality = 'high';
  // A feje akkor is beleférjen, ha ettől a dereka lejjebb csúszik.
  const head = (Math.max(0, mask.alpha.findIndex((a) => a > 128)) / mask.width / mask.height) * height;
  const up = Math.max(height * (1 - scale), Math.min(0, height * 0.04 - head * scale));
  out.setTransform(scale, 0, 0, scale, middle * (1 - scale), up);
  if (outline) out.drawImage(outlineOf(shape, outline, (Math.min(width, height) * 0.011) / scale), 0, 0);
  out.drawImage(person.canvas, 0, 0);
  return out.canvas as OffscreenCanvas;
}

/** Ennél kevesebb emberrel nincs mit kivágni. */
export const hasPerson = ({ alpha }: Mask) => alpha.reduce((sum, a) => sum + Number(a > 128), 0) / alpha.length > 0.03;
