import type { InputVideoTrack } from 'mediabunny';
import type { Look } from '../model/looks';
import type { Hdr } from '../model/types';
import { NEUTRAL } from './correction';
import { PictureRenderer, WHOLE } from './renderer';

export async function hdrOf(track: InputVideoTrack): Promise<Hdr | null> {
  const transfer = (await track.getColorSpace()).transfer as string | null | undefined;
  return transfer === 'hlg' || transfer === 'pq' ? transfer : null;
}

/** A hagyományos kép fehérje a HDR-skálán, nitben (ITU-R BT.2408), és a HDR-felvételek szokásos csúcsa. */
const [WHITE, PEAK] = [203, 1000];
/** Eddig (a fehérhez mérve) a fény változatlan, fölötte lágyan simul a csúcs felé: így a középtónusok világosak maradnak, és a csúcsfény sem ég ki. */
const KNEE = 0.5;

/** Egy kódérték (0–1) fényessége a hagyományos fehérhez mérve. */
export function brightness(code: number, transfer: Hdr): number {
  if (transfer === 'pq') {
    const p = code ** (1 / 78.84375);
    return (10_000 * (Math.max(0, p - 0.8359375) / (18.8515625 - 18.6875 * p)) ** (1 / 0.1593017578125)) / WHITE;
  }
  const scene = code <= 0.5 ? (code * code) / 3 : (Math.exp((code - 0.55991073) / 0.17883277) + 0.28466892) / 12;
  return (PEAK * scene ** 1.2) / WHITE;
}

/** Mekkora legyen ez a fényesség hagyományos képen, 0–1, a képernyő görbéje szerint. */
export function wantedTone(light: number): number {
  const top = (1 - Math.exp(-(PEAK / WHITE - KNEE) / (1 - KNEE)));
  const y = light <= KNEE ? light : KNEE + ((1 - KNEE) * (1 - Math.exp(-(light - KNEE) / (1 - KNEE)))) / top;
  const v = Math.min(1, Math.max(0, y));
  return v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
}

/** Amit a böngésző ad (0–255), abból mi legyen (0–1). `seen` a böngésző válasza egyenletesen növekvő kódértékekre. */
export function correctingCurve(seen: readonly number[], transfer: Hdr): number[] {
  const wanted = seen.map((_, i) => wantedTone(brightness(i / (seen.length - 1), transfer)));
  return Array.from({ length: 256 }, (_, v) => {
    if (v === 0) return 0;
    if (v === 255) return 1;
    const after = seen.findIndex((g) => g >= v);
    if (after < 0) return 1;
    if (after === 0 || seen[after] === v) {
      // Több kódérték is lehet ugyanaz a szürke: a közepük számít.
      let last = after;
      while (seen[last + 1] === v) last++;
      return (wanted[after] + wanted[last]) / 2;
    }
    const part = (v - seen[after - 1]) / (seen[after] - seen[after - 1]);
    return wanted[after - 1] + (wanted[after] - wanted[after - 1]) * part;
  });
}

export interface HdrFix {
  /** A javítás a videókártyának, és képpontonként. */
  look: Look;
  curve: number[];
}

const [LEVELS, CELL] = [256, 4];
const NODES = 33;

/**
 * A böngészők a HDR-képet a saját módszerükkel alakítják át, és a középtónusok közben jóval sötétebbek lesznek. Hogy mennyivel,
 * az böngészőnként más, ezért nem tudni kell, hanem megmérni: egy HDR-szürkelépcsőt rajzoltatunk ki vele. Null, ha itt ez nem megy.
 * A lejátszó képét a böngésző más úton alakítja át, azt innen nem lehet megmérni, ezért ahhoz nem nyúlunk.
 */
function measure(transfer: Hdr): HdrFix | null {
  try {
    const [width, height] = [LEVELS * CELL, 16];
    const planes = new Uint16Array(width * height * 1.5).fill(512);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) planes[y * width + x] = 64 + Math.round((876 * Math.floor(x / CELL)) / (LEVELS - 1));
    const frame = new VideoFrame(planes, {
      format: 'I420P10' as VideoPixelFormat, codedWidth: width, codedHeight: height, timestamp: 0,
      colorSpace: { primaries: 'bt2020' as VideoColorPrimaries, transfer: transfer as VideoTransferCharacteristics, matrix: 'bt2020-ncl' as VideoMatrixCoefficients, fullRange: false },
    });
    const context = new OffscreenCanvas(width, height).getContext('2d')!;
    context.drawImage(frame, 0, 0);
    frame.close();
    const { data } = context.getImageData(0, height / 2, width, 1);
    const seen = Array.from({ length: LEVELS }, (_, i) => data[4 * (i * CELL + CELL / 2) + 1]);
    // Ha nem nő végig, vagy üres, a böngésző nem érti a formátumot.
    if (seen[LEVELS - 1] < 200 || seen.some((v, i) => i > 0 && v < seen[i - 1] - 2)) return null;
    for (let i = 1; i < LEVELS; i++) seen[i] = Math.max(seen[i], seen[i - 1]);
    const curve = correctingCurve(seen, transfer);
    const nodes = Array.from({ length: NODES }, (_, i) => {
      const at = (i / (NODES - 1)) * 255;
      const low = Math.min(254, Math.floor(at));
      return curve[low] + (curve[low + 1] - curve[low]) * (at - low);
    });
    const cube = new Uint8Array(3 * NODES ** 3);
    for (let i = 0; i < NODES ** 3; i++) cube.set([nodes[i % NODES], nodes[Math.floor(i / NODES) % NODES], nodes[Math.floor(i / NODES ** 2)]].map((v) => Math.round(255 * v)), 3 * i);
    const same = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
    return { curve, look: { id: `hdr-${transfer}`, name: '', matrix: same, cube: { size: NODES, data: cube } } };
  } catch {
    return null;
  }
}

const measured = new Map<Hdr, HdrFix | null>();
export function hdrFix(transfer: Hdr | null | undefined): HdrFix | null {
  if (!transfer) return null;
  if (!measured.has(transfer)) measured.set(transfer, measure(transfer));
  return measured.get(transfer)!;
}

/** Kicsinyített kockák képpontjai, helyben javítva. */
export function fixPixels(rgba: Uint8ClampedArray, fix: HdrFix | null) {
  if (!fix) return;
  for (let i = 0; i < rgba.length; i += 4) for (let c = 0; c < 3; c++) rgba[i + c] = 255 * fix.curve[rgba[i + c]];
}

/** Teljes kockák javítása, a kép méretében; a rajzolója az első használatkor készül el. */
export class HdrPainter {
  private renderer: PictureRenderer | null = null;
  private size = '';

  constructor(private readonly fix: HdrFix) {}

  /** Visszarajzolja a javított képet ugyanarra a vászonra. */
  apply(context: OffscreenCanvasRenderingContext2D) {
    const { canvas } = context;
    const size = `${canvas.width}×${canvas.height}`;
    if (size !== this.size) {
      this.close();
      this.renderer = new PictureRenderer(canvas.width, canvas.height);
      this.size = size;
    }
    context.globalCompositeOperation = 'copy';
    context.drawImage(this.renderer!.draw(canvas, NEUTRAL, WHOLE, this.fix.look), 0, 0);
    context.globalCompositeOperation = 'source-over';
  }

  close() {
    this.renderer?.close();
    this.renderer = null;
    this.size = '';
  }
}

/** Ehhez a felvételhez kell-e, és lehet-e javítani. */
export async function hdrPainter(track: InputVideoTrack): Promise<HdrPainter | null> {
  const fix = hdrFix(await hdrOf(track));
  return fix && PictureRenderer.supported() ? new HdrPainter(fix) : null;
}
