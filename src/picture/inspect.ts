import { CanvasSink, EncodedPacketSink, type InputVideoTrack } from 'mediabunny';
import type { Range } from '../audio/silence';
import { measureGrain } from './grain';
import { fixPixels, hdrFix, hdrOf } from './hdr';
import { measureShake } from './shake';

/** Egy felvétel képe pár rövid minta alapján. */
export interface Look {
  /** Mennyit rázkódik a kép, a magassága ezrelékében. */
  shake: number;
  /** A kép átlagos világossága, 0–1. */
  light: number;
  /** A képzaj szórása, 0–1. */
  grain: number;
}

const median = (values: readonly number[]) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;

/**
 * A kéz remegése: mennyire tér el a kamera útja a saját simított útjától. A lassú, szándékos mozgást és a
 * kép előtt mozgó embert nem számolja.
 */
export function shakiness(moves: readonly { dx: number; dy: number; agree: number }[], rate: number): number {
  const reach = Math.max(2, Math.round(rate * 0.25));
  let [x, y] = [0, 0];
  const path = moves.map((m, i) => {
    if (i > 0 && m.agree >= 0.25) [x, y] = [x + m.dx, y + m.dy];
    return { x, y };
  });
  const off: number[] = [];
  for (let i = reach; i + reach < path.length; i++) {
    const near = path.slice(i - reach, i + reach + 1);
    const mean = near.reduce((sum, p) => ({ x: sum.x + p.x / near.length, y: sum.y + p.y / near.length }), { x: 0, y: 0 });
    off.push((path[i].x - mean.x) ** 2 + (path[i].y - mean.y) ** 2);
  }
  return off.length ? 1000 * Math.sqrt(off.reduce((a, b) => a + b, 0) / off.length) : 0;
}

/** Kulcskockától indul, hogy 4K-nál se kelljen hozzá sokat kicsomagolni. */
export async function inspectPicture(track: InputVideoTrack, windows: readonly Range[], onStep: () => void, signal: AbortSignal): Promise<Look> {
  const fix = hdrFix(await hdrOf(track));
  const packets = new EncodedPacketSink(track);
  const full = new CanvasSink(track, { poolSize: 1 });
  const [shakes, lights, grains]: number[][] = [[], [], []];
  for (const { from, to } of windows) {
    signal.throwIfAborted();
    const key = await packets.getKeyPacket(from, { metadataOnly: true });
    const start = key?.timestamp ?? from;
    const canvas = (await full.getCanvas(start + 1e-3))?.canvas;
    if (canvas) {
      const context = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D;
      const [w, h] = [Math.min(256, canvas.width), Math.min(256, canvas.height)];
      for (const at of [0.2, 0.5, 0.8]) {
        grains.push(measureGrain(context.getImageData(Math.round((canvas.width - w) * at), Math.round((canvas.height - h) * 0.4), w, h).data, w, h));
      }
      const small = new OffscreenCanvas(32, 18).getContext('2d', { willReadFrequently: true })!;
      small.drawImage(canvas, 0, 0, 32, 18);
      const { data } = small.getImageData(0, 0, 32, 18);
      fixPixels(data, fix);
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      lights.push(sum / (data.length / 4) / 255);
    }
    const moves = await measureShake(track, start, start + to - from, () => {}, signal);
    shakes.push(shakiness(moves, moves.length / (to - from)));
    onStep();
  }
  return { shake: median(shakes), light: median(lights), grain: median(grains) };
}
