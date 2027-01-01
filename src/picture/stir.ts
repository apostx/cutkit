import { CanvasSink, EncodedPacketSink, type InputVideoTrack } from 'mediabunny';
import { apart } from './scenes';

const [WIDTH, HEIGHT] = [48, 27];
/** Ennyi másodpercenként nézünk rá a képre. */
const STEP = 2;
/** Ekkora átlagos változásnál (0–255) már történik valami a képen: mozog a kamera, vagy más látszik. A beszélő ember fejmozgása ennél jóval kisebb. */
export const STIR = 11;

/** Mikor változik meg jelentősen a kép egy felvétel [from, to) részén. Ahol lehet, kulcskockákat néz, ezért hosszú 4K-nál is gyors. */
export async function findStir(track: InputVideoTrack, from: number, to: number, onTime: (time: number) => void, signal?: AbortSignal): Promise<{ time: number; change: number }[]> {
  const sink = new CanvasSink(track, { width: WIDTH, height: HEIGHT, fit: 'fill', poolSize: 1 });
  const packets = new EncodedPacketSink(track);
  const out: { time: number; change: number }[] = [];
  let before: Uint8ClampedArray | null = null;
  let last = -Infinity;
  for (let at = from + 0.01; at < to; at += STEP) {
    signal?.throwIfAborted();
    const key = await packets.getKeyPacket(at, { metadataOnly: true });
    const time = key && key.timestamp >= from && at - key.timestamp < STEP / 2 ? key.timestamp + 1e-3 : at;
    if (time - last < STEP / 4) continue;
    last = time;
    const canvas = (await sink.getCanvas(time))?.canvas;
    const context = canvas?.getContext('2d') as OffscreenCanvasRenderingContext2D | undefined;
    if (!context) continue;
    const pixels = context.getImageData(0, 0, WIDTH, HEIGHT).data;
    if (before) out.push({ time, change: apart(before, pixels) });
    before = pixels;
    onTime(time);
  }
  return out;
}
