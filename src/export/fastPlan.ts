import { EncodedPacketSink, type EncodedPacket, type InputVideoTrack } from 'mediabunny';
import type { PlacedSegment } from '../audio/pcm';
import type { OpenMedia } from '../media/open';
import { gainOf, speedOf } from '../model/timeline';
import type { Segment } from '../model/types';

const META = { metadataOnly: true } as const;
const EPS = 1e-4;

/** Egy folyamatos képszakasz, kulcskockára igazítva: ezt lehet újrakódolás nélkül átmásolni. */
export interface FastRun {
  sourceId: string;
  /** Hol kezdődik a kész videóban. */
  outStart: number;
  /** Az első képkocka tényleges ideje a forrásban (≤ in). */
  start: number;
  /** Az utolsó képkocka vége a forrásban. */
  end: number;
  /** Az utolsó másolandó csomag sorszáma, dekódolási sorrendben. */
  lastSequence: number;
}

export interface FastPlan {
  runs: FastRun[];
  /** A hang szakaszai; a némítás a képszakaszon belül is válthat. */
  sound: PlacedSegment[];
  duration: number;
  /** A legnagyobb eltérés a kért és a tényleges vágás között, másodpercben. */
  maxDrift: number;
  /** Másolható-e a hang is, vagy azt újra kell kódolni? */
  audio: 'none' | 'copy' | 'encode';
}

export type FastResult = { ok: true; plan: FastPlan } | { ok: false; reason: string };

/** Csak ezeket a kodekeket tesszük változatlanul MP4-be. */
const MP4_VIDEO = ['avc', 'hevc', 'vp9', 'av1'];
const MP4_AUDIO = ['aac', 'mp3', 'opus'];

/** A megtartott képkockák közül a legközelebbi olyan pont `out`-hoz, ahol rés nélkül meg lehet állni. */
function pickEnd(gop: EncodedPacket[], out: number) {
  // A B-kockák miatt a dekódolási és a megjelenítési sorrend eltér. Csak ott állhatunk meg,
  // ahol az addig dekódolt kockák megjelenítési sorrendben is hézagmentesek.
  const sorted = gop.map((p) => p.timestamp).sort((a, b) => a - b);
  let max = -Infinity;
  let latest = gop[0];
  let best: { sequence: number; end: number } | null = null;
  gop.forEach((packet, i) => {
    if (packet.timestamp > max) {
      max = packet.timestamp;
      latest = packet;
    }
    if (max !== sorted[i]) return;
    const end = max + latest.duration;
    if (!best || Math.abs(end - out) < Math.abs(best.end - out) - EPS) {
      best = { sequence: packet.sequenceNumber, end };
    }
  });
  return best as { sequence: number; end: number } | null;
}

async function align(media: OpenMedia, segment: { in: number; out: number }) {
  const sink = new EncodedPacketSink(media.video);
  const startKey = (await sink.getKeyPacket(segment.in + EPS, META)) ?? (await sink.getFirstKeyPacket(META));
  if (!startKey) throw new Error('A videóban nincs kulcskocka.');
  const endKey = (await sink.getKeyPacket(segment.out - EPS, META)) ?? startKey;

  const gop: EncodedPacket[] = [];
  for await (const packet of sink.packets(endKey, undefined, META)) {
    if (packet.type === 'key' && packet.sequenceNumber !== endKey.sequenceNumber) break;
    // Nyílt GOP: a kulcskocka előtti képek az előző (kivágott) részre hivatkoznának.
    if (packet.timestamp < startKey.timestamp) continue;
    gop.push(packet);
  }
  const end = pickEnd(gop, segment.out);
  if (!end) throw new Error('Nem található vágási pont.');
  return { start: startKey.timestamp, end: end.end, lastSequence: end.sequence };
}

export function sameBytes(a: AllowSharedBufferSource | undefined, b: AllowSharedBufferSource | undefined): boolean {
  if (!a || !b) return a === b;
  const view = (x: AllowSharedBufferSource) =>
    ArrayBuffer.isView(x) ? new Uint8Array(x.buffer, x.byteOffset, x.byteLength) : new Uint8Array(x);
  const x = view(a);
  const y = view(b);
  return x.length === y.length && x.every((v, i) => v === y[i]);
}

/** A képük folytatódik-e; a hangjuk közben változhat. */
const samePicture = (a: Segment, b: Segment) => a.sourceId === b.sourceId && Math.abs(a.out - b.in) < 1e-6 && speedOf(a) === speedOf(b) && a.view === b.view;

/** Ami a forrásban is folytatódik, az a kép szempontjából egy szakasz, akkor is, ha a hang némára vált. */
export function groupRuns<T extends Segment>(segments: T[]): T[][] {
  const groups: T[][] = [];
  for (const segment of segments) {
    const group = groups[groups.length - 1];
    if (group && samePicture(group[group.length - 1], segment)) group.push(segment);
    else groups.push([segment]);
  }
  return groups;
}

/** Lehet-e változtatás nélkül MP4-be tenni? Null, ha igen. */
export async function unsupportedVideo(track: InputVideoTrack): Promise<string | null> {
  const codec = await track.getCodec();
  return codec && MP4_VIDEO.includes(codec) ? null : 'Ezt a videóformátumot csak újrakódolva lehet MP4-be menteni.';
}

/** Ugyanazokkal a beállításokkal készült-e a két felvétel, vagyis a képük egy sávba tehető? */
export async function sameVideo(a: InputVideoTrack, b: InputVideoTrack): Promise<boolean> {
  if (a === b) return true;
  const [x, y] = await Promise.all([a.getDecoderConfig(), b.getDecoderConfig()]);
  return !!x && !!y
    && x.codec === y.codec
    && x.codedWidth === y.codedWidth
    && x.codedHeight === y.codedHeight
    && sameBytes(x.description, y.description)
    && (await a.getRotation()) === (await b.getRotation());
}

async function videoMismatch(segments: Segment[], media: Map<string, OpenMedia>): Promise<string | null> {
  const [first, ...others] = [...new Set(segments.map((s) => s.sourceId))].map((id) => media.get(id)!.video);
  for (const other of others) {
    if (!(await sameVideo(first, other))) return 'A behozott videók felvételi beállításai eltérnek, ezért össze kell őket kódolni.';
  }
  return unsupportedVideo(first);
}

/** Megnézi, összefűzhetők-e a szakaszok újrakódolás nélkül, és mennyit csúsznak közben a vágások. */
export async function planFast(segments: Segment[], media: Map<string, OpenMedia>): Promise<FastResult> {
  const mismatch = await videoMismatch(segments, media);
  if (mismatch) return { ok: false, reason: mismatch };
  if (segments.some((s) => speedOf(s) !== 1)) return { ok: false, reason: 'Az átállított sebességű részt újra kell kódolni.' };

  const groups = groupRuns(segments);
  const runs: FastRun[] = [];
  const sound: PlacedSegment[] = [];
  let maxDrift = 0;
  let outStart = 0;
  for (const group of groups) {
    const { sourceId, in: from } = group[0];
    const { out: to } = group[group.length - 1];
    const run = { sourceId, outStart, ...(await align(media.get(sourceId)!, { in: from, out: to })) };

    const previous = runs[runs.length - 1];
    if (previous?.sourceId === sourceId && previous.start < run.start + EPS && run.start < previous.end - EPS) {
      return { ok: false, reason: 'Az egyik kivágott rész ehhez túl rövid, ott a videó egy része megismétlődne.' };
    }
    runs.push(run);
    maxDrift = Math.max(maxDrift, Math.abs(run.start - from), Math.abs(run.end - to));

    group.forEach((segment, i) => {
      const start = i === 0 ? run.start : segment.in;
      const end = i === group.length - 1 ? run.end : segment.out;
      if (end > start) sound.push({ sourceId, start, end, outStart: outStart + start - run.start, muted: segment.muted, ...(segment.fixed && { fixed: true }), ...(segment.gain !== undefined && { gain: segment.gain }), ...(segment.fadeIn && { fadeIn: segment.fadeIn }), ...(segment.fadeOut && { fadeOut: segment.fadeOut }), ...(segment.lead && { lead: segment.lead }), ...(segment.tail && { tail: segment.tail }) });
    });
    outStart += run.end - run.start;
  }
  return { ok: true, plan: { runs, sound, duration: outStart, maxDrift, audio: await planAudio(segments, media) } };
}

export async function planAudio(segments: Segment[], media: Map<string, OpenMedia>): Promise<FastPlan['audio']> {
  const audible = segments.filter((s) => !s.muted && media.get(s.sourceId)!.audio);
  if (audible.length === 0) return 'none';
  if (audible.length < segments.length || audible.some((s) => speedOf(s) !== 1 || gainOf(s) !== 1 || s.fadeIn || s.fadeOut || s.lead || s.tail || media.get(s.sourceId)!.shift !== undefined)) return 'encode';
  const tracks = [...new Set(audible.map((s) => media.get(s.sourceId)!.audio!))];
  const codec = await tracks[0].getCodec();
  if (!codec || !MP4_AUDIO.includes(codec)) return 'encode';
  const config = await tracks[0].getDecoderConfig();
  for (const track of tracks.slice(1)) {
    const c = await track.getDecoderConfig();
    const same = c && config
      && c.codec === config.codec
      && c.sampleRate === config.sampleRate
      && c.numberOfChannels === config.numberOfChannels
      && sameBytes(c.description, config.description);
    if (!same) return 'encode';
  }
  return 'copy';
}
