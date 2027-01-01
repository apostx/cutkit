import { CanvasSink, EncodedPacketSink, type InputVideoTrack } from 'mediabunny';
import type { Range } from '../audio/silence';

const [WIDTH, HEIGHT] = [48, 27];
/** Ennél rövidebb sötétség fel sem tűnik. */
const SHORTEST = 0.3;
/** A széleit ennyi másodperces pontossággal keressük meg. */
const FINE = 0.1;
/** Legfeljebb ilyen sűrűn nézünk rá kulcskockákra. */
const SPARSE = 1;
const SLOT = 0.25;

/** Teljesen fekete-e: a legvilágosabb pontok sem látszanak. Az éjszakai felvétel nem az. */
export function isBlack(rgba: Uint8ClampedArray): boolean {
  let bright = 0;
  for (let i = 0; i < rgba.length; i += 4) if (Math.max(rgba[i], rgba[i + 1], rgba[i + 2]) > 26) bright++;
  return bright < rgba.length / 4 / 200;
}

/** Fekete részek egy felvétel [from, to) szakaszán. Csak a kulcskockákat, a széleket és a gyanúsan kis adatú részeket nézi, ezért hosszú 4K-nál is gyors. */
export async function findBlack(track: InputVideoTrack, from: number, to: number, onTime: (time: number) => void, signal?: AbortSignal): Promise<Range[]> {
  const sink = new CanvasSink(track, { width: WIDTH, height: HEIGHT, fit: 'fill', poolSize: 1 });
  const seen = new Map<number, boolean>();
  const black = async (time: number) => {
    const known = seen.get(time);
    if (known !== undefined) return known;
    signal?.throwIfAborted();
    const canvas = (await sink.getCanvas(time))?.canvas;
    const context = canvas?.getContext('2d') as OffscreenCanvasRenderingContext2D | undefined;
    const answer = !!context && isBlack(context.getImageData(0, 0, WIDTH, HEIGHT).data);
    seen.set(time, answer);
    return answer;
  };
  const last = Math.max(from, to - 0.05);
  const times = [from + 1e-3, last];
  const packets = new EncodedPacketSink(track);
  const first = await packets.getKeyPacket(from, { metadataOnly: true }) ?? await packets.getFirstPacket({ metadataOnly: true });
  /** Negyed másodpercenként a kulcskockák közti adat mennyisége. */
  const bytes: number[] = [];
  let key = -Infinity;
  if (first) {
    for await (const { type, timestamp, byteLength } of packets.packets(first, undefined, { metadataOnly: true })) {
      if (timestamp > last + 1) break;
      if (timestamp < from || timestamp > last) continue;
      if (type === 'key' && timestamp - key >= SPARSE) {
        key = timestamp;
        times.push(timestamp + 1e-3);
      } else if (type !== 'key') {
        const slot = Math.floor((timestamp - from) / SLOT);
        bytes[slot] = (bytes[slot] ?? 0) + byteLength;
      }
    }
  }
  // Két kulcskocka közti fekete részt a mérete árul el: a fekete kép szinte semmi adat. Az állókép is ilyen, ezért meg is nézzük.
  const usual = bytes.filter((b) => b !== undefined).sort((a, b) => a - b);
  const small = (usual[usual.length >> 1] ?? 0) * 0.15;
  bytes.forEach((size, slot) => {
    if (size < small && !(bytes[slot - 1] < small && bytes[slot - 2] < small && slot % 4)) times.push(Math.min(last, from + (slot + 0.5) * SLOT));
  });
  times.sort((a, b) => a - b);

  const out: Range[] = [];
  for (const time of times) {
    onTime(time);
    if (time <= (out[out.length - 1]?.to ?? -1) || !(await black(time))) continue;
    let [a, b] = [time, time];
    while (a - FINE > from && (await black(a - FINE))) a -= FINE;
    while (b + FINE < to && (await black(b + FINE))) b += FINE;
    const range = { from: a - FINE <= from ? from : a, to: b + FINE >= to ? to : b + FINE };
    if (range.to - range.from >= SHORTEST) out.push(range);
  }
  return out;
}
