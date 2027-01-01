import { CanvasSink, type InputVideoTrack } from 'mediabunny';
import { toGray } from './follow';
import { MotionMeter } from './motion';

/** Ekkora képen mérünk: kicsin a mérés is gyors, és képpontnál finomabban így is pontos. */
const SIDE = 480;

/** Kockánként a kép mozgása, a kép méretének arányában. */
export async function measureShake(track: InputVideoTrack, from: number, to: number, onTime: (time: number) => void, signal?: AbortSignal) {
  const [w, h] = [await track.getDisplayWidth(), await track.getDisplayHeight()];
  const scale = SIDE / Math.max(w, h);
  const [width, height] = [Math.round((w * scale) / 2) * 2, Math.round((h * scale) / 2) * 2];
  const meter = new MotionMeter();
  const moves: { time: number; dx: number; dy: number; turn: number; agree: number }[] = [];
  for await (const { canvas, timestamp } of new CanvasSink(track, { width, height, fit: 'fill', poolSize: 1 }).canvases(from, to)) {
    signal?.throwIfAborted();
    const context = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D;
    const { dx, dy, turn, agree } = meter.add(toGray(context.getImageData(0, 0, width, height).data, width, height));
    moves.push({ time: timestamp, dx: dx / width, dy: dy / height, turn, agree });
    onTime(timestamp);
  }
  return moves;
}
