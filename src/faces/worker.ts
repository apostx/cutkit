import { CanvasSink } from 'mediabunny';
import * as ort from 'onnxruntime-web/wasm';
import { openMedia } from '../media/open';
import { FaceDetector, FaceMatcher, faceChip, searchSize, type Face } from './detector';
import sface from './models/sface.onnx?url';
import yunet from './models/yunet.onnx?url';
import { portrait } from './people';
import { FOLLOW, Tracker, roomy, simplify, type FacePoint } from './track';

/** Ennyi képet nézünk meg másodpercenként. */
const RATE = 8;
/** Arconként ennyi képből azonosítunk, legalább ekkora időközzel. */
const SHOTS = 3;
const APART = 0.5;

export type FaceRequest =
  /** Korábban talált emberek arcképe, hogy az új részekben is felismerjük őket. */
  | { type: 'known'; pictures: string[] }
  | { type: 'look'; file: File; from: number; to: number };

export interface FoundFace {
  points: FacePoint[];
  prints: Float32Array[];
  picture: string;
  /** A legjobb arckép szélessége a keresett képen, képpont. */
  pixels: number;
}
export type FaceMessage =
  | { type: 'prints'; prints: Float32Array[] }
  /** Ennyi másodpercet néztünk át az előző jelzés óta. */
  | { type: 'step'; seconds: number }
  | { type: 'found'; faces: FoundFace[] }
  | { type: 'error'; message: string };

const send = (message: FaceMessage) => self.postMessage(message);

const fetchModel = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Az arckereső nem töltődött le. Ellenőrizd a netet, és próbáld újra.');
  return new Uint8Array(await response.arrayBuffer());
};
let tools: Promise<{ detector: FaceDetector; matcher: FaceMatcher }> | null = null;
const load = () => (tools ??= Promise.all([fetchModel(yunet), fetchModel(sface)]).then(async ([a, b]) => ({
  detector: await FaceDetector.load(ort, a), matcher: await FaceMatcher.load(ort, b),
})));

async function toPicture(chip: Uint8ClampedArray): Promise<string> {
  const size = Math.sqrt(chip.length / 4);
  const canvas = new OffscreenCanvas(size, size);
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(chip), size, size), 0, 0);
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 })).arrayBuffer());
  return `data:image/jpeg;base64,${btoa(String.fromCharCode(...bytes))}`;
}

async function fromPicture(picture: string): Promise<Uint8ClampedArray> {
  const image = await createImageBitmap(await (await fetch(picture)).blob());
  const context = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, image.width, image.height).data;
}

interface Shot {
  time: number;
  value: number;
  pixels: number;
  chip: Uint8ClampedArray;
}

async function look(file: File, from: number, to: number): Promise<FoundFace[]> {
  const { detector, matcher } = await load();
  const { input, video } = await openMedia(file);
  try {
    const size = searchSize(await video.getDisplayWidth(), await video.getDisplayHeight());
    const tracker = new Tracker(size.width / size.height);
    const album = new Map<object, Shot[]>();
    const times = Array.from({ length: Math.max(1, Math.ceil((to - from) * RATE)) }, (_, i) => from + i / RATE);
    let at = 0;
    for await (const frame of new CanvasSink(video, { ...size, fit: 'fill', poolSize: 1 }).canvasesAtTimestamps(times)) {
      const time = times[at++];
      send({ type: 'step', seconds: Math.min(1 / RATE, to - time) });
      if (!frame) continue;
      const context = frame.canvas.getContext('2d') as OffscreenCanvasRenderingContext2D;
      const picture = { data: context.getImageData(0, 0, size.width, size.height).data, ...size };
      tracker.add(time, await detector.find(picture, FOLLOW));
      for (const track of tracker.current(time)) {
        const face: Face = track.faces[track.faces.length - 1];
        const shots = album.get(track) ?? [];
        const value = portrait(face);
        const near = shots.find((s) => time - s.time < APART);
        if (face.score < 0.6 || (near ? near.value >= value : shots.length === SHOTS && shots[SHOTS - 1].value >= value)) continue;
        const shot = { time, value, pixels: face.width * size.width, chip: faceChip(picture, face) };
        album.set(track, [...shots.filter((s) => s !== near), shot].sort((a, b) => b.value - a.value).slice(0, SHOTS));
      }
    }
    const found: FoundFace[] = [];
    for (const track of tracker.finish()) {
      const shots = album.get(track);
      if (!shots) continue;
      const prints: Float32Array[] = [];
      for (const { chip } of shots) prints.push(await matcher.print(chip));
      found.push({ points: simplify(roomy(track.points)), prints, picture: await toPicture(shots[0].chip), pixels: shots[0].pixels });
    }
    return found;
  } finally {
    input.dispose();
  }
}

// A feladatok sorban készülnek el, akkor is, ha egyszerre több érkezik.
let queue = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<FaceRequest>) => {
  queue = queue.then(async () => {
    try {
      if (data.type === 'look') return send({ type: 'found', faces: await look(data.file, data.from, data.to) });
      const { matcher } = await load();
      const prints: Float32Array[] = [];
      for (const picture of data.pictures) prints.push(await matcher.print(await fromPicture(picture)));
      send({ type: 'prints', prints });
    } catch (error) {
      send({ type: 'error', message: error instanceof Error ? error.message : String(error) });
    }
  });
};
