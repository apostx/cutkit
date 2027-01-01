import { CanvasSink, type InputVideoTrack } from 'mediabunny';
import type { FollowedPoint } from '../export/client';
import { RegionTracker, SURE, toGray, type Gray, type Region } from './follow';

/** Ennyi képet néz másodpercenként; gyors mozgásnál ennyi kell, hogy két kép közt ne ugorjon messzire. */
const RATE = 30;
/** Ennyi egymást követő bizonytalan kép után feljebb nem megy: valószínűleg elveszett. */
const PATIENCE = 6;
/** Visszafelé ekkora darabokban nézi a videót, mert hátrafelé nem lehet kibontani. */
const BACK = 2;
const WIDTH = 640;

/** Követi a részletet előre, majd vissza is, amíg látja. */
export async function followBoth(
  track: InputVideoTrack, { from, to, time, region }: { from: number; to: number; time: number; region: Region },
  onProgress: (ratio: number) => void, signal?: AbortSignal,
): Promise<FollowedPoint[]> {
  const ratio = (await track.getDisplayHeight()) / (await track.getDisplayWidth());
  const [width, height] = [WIDTH, Math.round((WIDTH * ratio) / 2) * 2];
  const sink = new CanvasSink(track, { width, height, fit: 'fill', poolSize: 1 });
  const rate = Math.min(RATE, (await track.computePacketStats(100)).averagePacketRate || RATE);
  async function* pictures(a: number, b: number): AsyncGenerator<{ time: number; gray: Gray }> {
    const times = Array.from({ length: Math.max(0, Math.ceil((b - a) * rate)) }, (_, i) => a + i / rate);
    let i = 0;
    for await (const frame of sink.canvasesAtTimestamps(times)) {
      signal?.throwIfAborted();
      const at = times[i++];
      if (!frame) continue;
      const context = frame.canvas.getContext('2d') as OffscreenCanvasRenderingContext2D;
      yield { time: at, gray: toGray(context.getImageData(0, 0, width, height).data, width, height) };
    }
  }
  const start: Region = { x: region.x * width, y: region.y * height, width: region.width * width, height: region.height * height };
  const points: FollowedPoint[] = [];
  let done = 0;
  const total = Math.max(0.1, to - from);

  /** Egy irány; a `next` sorban adja a képeket. Hamissal jelzi, ha elveszett. */
  const walk = () => {
    let tracker: RegionTracker | null = null;
    let doubt: FollowedPoint[] = [];
    return (at: number, gray: Gray): boolean => {
      done += 1 / rate;
      onProgress(Math.min(1, done / total));
      if (!tracker) {
        tracker = new RegionTracker(gray, start);
        if (points.length === 0) points.push({ time: at, x: region.x, y: region.y, scale: 1 });
        return true;
      }
      const found = tracker.update(gray);
      const point = { time: at, x: found.x / width, y: found.y / height, scale: found.width / start.width };
      doubt.push(point);
      if (found.sure >= SURE) {
        points.push(...doubt); // rövid bizonytalanság után megint megvan
        doubt = [];
      }
      const inside = found.x > 0 && found.x < width && found.y > 0 && found.y < height;
      return inside && doubt.length < PATIENCE;
    };
  };

  const ahead = walk();
  for await (const { time: at, gray } of pictures(time, to)) if (!ahead(at, gray)) break;
  done = to - time;
  const back = walk();
  let alive = true;
  for (let end = time + 1 / rate; alive && end > from + 1e-3; end -= BACK) {
    const held: { time: number; gray: Gray }[] = [];
    for await (const picture of pictures(Math.max(from, end - BACK), end)) held.push(picture);
    while (alive && held.length) {
      const { time: at, gray } = held.pop()!;
      alive = back(at, gray);
    }
  }
  return thin(points.sort((a, b) => a.time - b.time));
}

/** Elhagyja azokat a pontokat, amik nélkül az út alig változik. */
function thin(points: readonly FollowedPoint[], slack = 0.003): FollowedPoint[] {
  if (points.length < 3) return [...points];
  const [first, last] = [points[0], points[points.length - 1]];
  let [worst, at] = [slack, -1];
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    const t = (p.time - first.time) / (last.time - first.time);
    const off = (key: 'x' | 'y' | 'scale') => Math.abs(first[key] + (last[key] - first[key]) * t - p[key]);
    const error = Math.max(off('x'), off('y'), off('scale') * 0.1);
    if (error > worst) [worst, at] = [error, i];
  }
  return at < 0 ? [first, last] : [...thin(points.slice(0, at + 1), slack).slice(0, -1), ...thin(points.slice(at), slack)];
}
