import { EncodedPacket, EncodedPacketSink, type InputVideoTrack } from 'mediabunny';
import { Unsupported, isIdr } from '../bitstream/avc';
import { hevcRestart, isHevcRestart } from '../bitstream/hevc';
import type { OpenMedia } from '../media/open';
import type { PaintedSegment } from '../model/titles';
import { clipLength, isGentle, mainSourceId, speedOf } from '../model/timeline';
import { SAME, frameRateOf } from './retime';
import { groupRuns, sameVideo, unsupportedVideo } from './fastPlan';

const META = { metadataOnly: true } as const;
/** Ennyi eltérő formátumú anyagot igazítunk hozzá, másodpercben. Efölött a teljes újrakódolás a gyorsabb. */
const LONGEST_CONVERSION = 60;
/** Ennél több képkockát másodpercenként a YouTube sem tart meg. */
const MOST_FRAMES = 61;

/** A kész videó egy darabja: a kép újrakódolandó, vagy csomagonként átmásolható. */
export type SmartPart =
  | {
    kind: 'encode'; sourceId: string; from: number; to: number; outStart: number;
    /** Más formátumú felvétel (pl. intró): a méretét és a színeit is a többihez kell igazítani. */
    convert: boolean;
    speed: number;
    freeze?: true;
  }
  | {
    kind: 'copy'; sourceId: string; outStart: number;
    /** A kulcskocka ideje a forrásban, ahonnan másolunk. */
    from: number;
    /** Az első már nem kellő csomag sorszáma. */
    stop: number;
    /** Finom gyorsításnál minden kocka megmarad, csak sűrűbben követik egymást. */
    speed: number;
  };

export type EncodePart = Extract<SmartPart, { kind: 'encode' }>;

export interface SmartPlan {
  codec: 'avc' | 'hevc' | 'vp9';
  /** Ennek a felvételnek a beállításaival készül a teljes videó. */
  main: string;
  parts: SmartPart[];
  /** Van benne cím alatti rész, amire rajzolni is kell. */
  painted: boolean;
  duration: number;
}

/** Az újrakódolt kocka. Az ideje a rész kezdetétől a kész videó ütemében halad. */
export interface CodedFrame {
  data: Uint8Array;
  type: 'key' | 'delta';
  timestamp: number;
  duration: number;
}

export interface FrameCoder {
  encode(track: InputVideoTrack, part: EncodePart): AsyncIterable<CodedFrame>;
}

/**
 * Megtervezi, mely részeket kell a pontos vágáshoz újrakódolni. Lefelé csak kulcskockától lehet másolni,
 * ezért a szakasz elejétől az első kulcskockáig kódolunk; a végén csak akkor, ha a kockák sorrendje miatt
 * nem lehet pont ott megállni.
 */
export async function planSmart(segments: PaintedSegment[], media: Map<string, OpenMedia>): Promise<SmartPlan> {
  const main = mainSourceId(segments);
  const firstTrack = media.get(main)!.video;
  const unsupported = await unsupportedVideo(firstTrack);
  if (unsupported) throw new Unsupported(unsupported);
  const foreign = new Set<string>();
  for (const id of new Set(segments.map((s) => s.sourceId))) {
    if (!(await sameVideo(firstTrack, media.get(id)!.video))) foreign.add(id);
  }
  const converted = segments.reduce((sum, s) => sum + (foreign.has(s.sourceId) ? clipLength(s) : 0), 0);
  if (converted > LONGEST_CONVERSION) throw new Unsupported('Túl sok az eltérő formátumú felvétel, gyorsabb egyben újrakódolni.');
  const codec = await firstTrack.getCodec();
  if (codec !== 'avc' && codec !== 'hevc' && codec !== 'vp9') throw new Unsupported('Ehhez a videóformátumhoz még nincs okos mentés.');
  const { num, den } = await firstTrack.getPixelAspectRatio();
  if (num !== den) throw new Unsupported('A videó képpontjai nem négyzetesek.');

  const parts: SmartPart[] = [];
  let outStart = 0;
  for (const group of groupRuns(segments).flatMap(byPaint)) {
    const { sourceId, in: from } = group[0];
    const { out: to } = group[group.length - 1];
    const sink = new EncodedPacketSink(media.get(sourceId)!.video);
    const convert = foreign.has(sourceId);
    const speed = speedOf(group[0]);
    const encode = (a: number, b: number) => parts.push({ kind: 'encode', sourceId, from: a, to: b, outStart: outStart + (a - from) / speed, convert, speed, ...(group[0].freeze && { freeze: true as const }) });
    const length = (to - from) / speed;
    const dense = speed !== 1 && (!isGentle(speed) || (await frameRateOf(media.get(sourceId)!.video)) * speed > MOST_FRAMES);
    if (convert || dense || group[0].painted) {
      encode(from, to);
      outStart += length;
      continue;
    }

    const before = await sink.getKeyPacket(from + SAME, META);
    const first = !before ? await sink.getFirstKeyPacket(META)
      : before.timestamp >= from - SAME ? before : await sink.getNextKeyPacket(before, META);
    if (!first || first.timestamp >= to - SAME) {
      encode(from, to);
      outStart += length;
      continue;
    }
    if (codec !== 'vp9') {
      const packet = await sink.getKeyPacket(first.timestamp + 1e-6);
      if (!packet || !(codec === 'avc' ? isIdr : isHevcRestart)(packet.data, 4)) throw new Unsupported('A felvétel kulcskockái nem önállóak.');
    }

    // A vége: megállhatunk-e pont itt, vagyis minden kért kocka megvan-e az első fölösleges előtt?
    const lastKey = (await sink.getKeyPacket(to - SAME, META))!;
    const gop: EncodedPacket[] = [];
    let next: EncodedPacket | null = null;
    let early = false;
    for await (const packet of sink.packets(lastKey, undefined, META)) {
      if (next) {
        // Nyílt GOP: a következő kulcskocka után még jöhet olyan kocka, ami előtte jelenik meg.
        if (packet.timestamp > next.timestamp) break;
        early ||= packet.timestamp < to - SAME;
      } else if (packet.type === 'key' && packet.sequenceNumber !== lastKey.sequenceNumber) {
        next = packet;
      } else {
        gop.push(packet);
      }
    }
    let stop = next?.sequenceNumber ?? Infinity;
    const wanted = gop.filter((p) => p.timestamp < to - SAME).length;
    const clean = !early && gop.slice(0, wanted).every((p) => p.timestamp < to - SAME);
    if (clean) stop = gop[wanted]?.sequenceNumber ?? stop;
    else stop = lastKey.sequenceNumber;

    if (stop <= first.sequenceNumber) {
      encode(from, to);
    } else {
      // Ha a felvétel képe eleve később kezdődik (telefonnál gyakori), nincs mit kódolni előtte.
      if (before && first.timestamp > from + SAME) encode(from, first.timestamp);
      parts.push({ kind: 'copy', sourceId, from: first.timestamp, stop, speed, outStart: outStart + Math.max(0, first.timestamp - from) / speed });
      // Nyílt GOP-nál az utolsó kulcskocka elé eső kockák is ide tartoznak, mert utána vannak tárolva.
      if (!clean) encode(Math.min(...gop.map((p) => p.timestamp)), to);
    }
    outStart += length;
  }
  return { codec, main, parts, painted: segments.some((s) => s.painted), duration: outStart };
}

/** Egy folyamatos felvétel felbontása cím alatti és címtelen részekre. */
function byPaint(group: PaintedSegment[]): PaintedSegment[][] {
  const out: PaintedSegment[][] = [];
  for (const segment of group) {
    const last = out[out.length - 1];
    if (last && !last[0].painted === !segment.painted) last.push(segment);
    else out.push([segment]);
  }
  return out;
}

/** A kész képsáv csomagjai, sorban. */
export async function* smartPackets(
  plan: SmartPlan, media: Map<string, OpenMedia>, coder: FrameCoder | null,
): AsyncGenerator<EncodedPacket, void, void> {
  for (const part of plan.parts) {
    const track = media.get(part.sourceId)!.video;
    const pace = part.kind === 'copy' ? part.speed : 1;
    const at = (time: number) => part.outStart + Math.max(0, time - part.from) / pace;
    if (part.kind === 'encode') {
      if (!coder) throw new Error('Nincs kódoló.');
      for await (const { data, type, timestamp, duration } of coder.encode(track, part)) {
        yield new EncodedPacket(data, type, at(timestamp), duration);
      }
      continue;
    }
    const sink = new EncodedPacketSink(track);
    const start = await sink.getKeyPacket(part.from + 1e-6);
    if (!start) throw new Error('A vágási pont nem olvasható.');
    for await (const packet of sink.packets(start)) {
      if (packet.sequenceNumber >= part.stop) break;
      if (packet.timestamp < start.timestamp) continue; // nyílt GOP: ezek a kivágott részre épülnének
      const restart = plan.codec === 'hevc' && packet.sequenceNumber === start.sequenceNumber;
      yield packet.clone({ timestamp: at(packet.timestamp), ...(pace !== 1 && { duration: packet.duration / pace }), ...(restart && { data: hevcRestart(packet.data, 4) }) });
    }
  }
}
