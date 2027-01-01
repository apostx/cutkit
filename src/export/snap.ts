import { EncodedPacketSink } from 'mediabunny';
import type { OpenMedia } from '../media/open';
import type { Segment } from '../model/types';

const TOLERANCE = 1e-3;

/**
 * A vágásokat a képkockák valódi határára igazítja: az a kocka lesz az új rész első kockája, amelyik
 * a vágáskor látszott. Enélkül a kocka közepére eső vágásnál egy töredék-kocka maradna mindkét oldalon.
 *
 * Kameraváltásnál a két felvétel kockái nem egyszerre készültek. Ott a hang nem ugorhat, ezért az új kép a hanghoz
 * legközelebbi kockával indul, a maradék (legfeljebb fél kocka) pedig a `slip`. Így sok váltás után sem gyűlik össze.
 */
export async function snapSegments(segments: Segment[], media: Map<string, OpenMedia>): Promise<Segment[]> {
  const frameAt = (sourceId: string, time: number) => new EncodedPacketSink(media.get(sourceId)!.video).getPacket(time + TOLERANCE, { metadataOnly: true });
  const snap = async (sourceId: string, time: number, nearest = false) => {
    const packet = await frameAt(sourceId, time);
    // A felvétel előtt és után nincs mihez igazítani.
    if (!packet || time >= packet.timestamp + packet.duration - TOLERANCE) return time;
    return nearest && time - packet.timestamp > packet.duration / 2 ? packet.timestamp + packet.duration : packet.timestamp;
  };
  const ends = await Promise.all(segments.map(async ({ sourceId, out, freeze }) => (freeze ? out : snap(sourceId, out))));
  const starts = await Promise.all(segments.map(async ({ sourceId, in: time, freeze }) => (freeze ? time : snap(sourceId, time))));
  const snapped: Segment[] = [];
  for (const [i, segment] of segments.entries()) {
    const [before, after] = [segments[i - 1], snapped[i - 1]];
    let [start, slip] = [starts[i], segment.slip ?? 0];
    if (segment.follows && before && !segment.freeze) {
      // Itt tart a hang, amikor az előző darab képe véget ér.
      const sound = segment.in + slip + (after.out + (after.slip ?? 0) - before.out - (before.slip ?? 0));
      start = await snap(segment.sourceId, sound, true);
      slip = sound - start;
    }
    const { slip: _, ...rest } = segment;
    // Egyetlen kockán belüli pillanaton nincs mit igazítani.
    snapped.push(!segment.freeze && ends[i] > start ? { ...rest, in: start, out: ends[i], ...(Math.abs(slip) > 1e-5 && { slip }) } : segment);
  }
  return snapped;
}
