import { EncodedPacketSink } from 'mediabunny';
import type { OpenMedia } from '../media/open';
import type { Segment } from '../model/types';

const TOLERANCE = 1e-3;

/**
 * A vágásokat a képkockák valódi határára igazítja: az a kocka lesz az új rész első kockája, amelyik
 * a vágáskor látszott. Enélkül a kocka közepére eső vágásnál egy töredék-kocka maradna mindkét oldalon.
 */
export async function snapSegments(segments: Segment[], media: Map<string, OpenMedia>): Promise<Segment[]> {
  const snap = async (sourceId: string, time: number) => {
    const packet = await new EncodedPacketSink(media.get(sourceId)!.video).getPacket(time + TOLERANCE, { metadataOnly: true });
    // A felvétel előtt és után nincs mihez igazítani.
    return !packet || time >= packet.timestamp + packet.duration - TOLERANCE ? time : packet.timestamp;
  };
  return Promise.all(segments.map(async (segment) => {
    if (segment.freeze) return segment; // egyetlen kockán belüli pillanat, nincs mit igazítani
    const [start, end] = await Promise.all([snap(segment.sourceId, segment.in), snap(segment.sourceId, segment.out)]);
    return end > start ? { ...segment, in: start, out: end } : segment;
  }));
}
