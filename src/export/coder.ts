import { EncodedPacketSink, VideoSampleSink, type InputVideoTrack, type Rotation } from 'mediabunny';
import { Unsupported, mergeAvc, parseAvcConfig, type StreamMerge } from '../bitstream/avc';
import { hevcRestart, mergeHevc } from '../bitstream/hevc';
import { rawFrames } from '../media/frames';
import type { OpenMedia } from '../media/open';
import { TitleBurner, canBurn } from '../picture/burn';
import type { TitleRaster } from '../picture/titles';
import type { PlacedCover } from '../model/covers';
import type { GhostReel, InsertReel } from './reel';
import { completeColors, knownColors, relabel, toI420 } from '../picture/yuv';
import { sameBytes } from './fastPlan';
import { SAME, frameRateOf, frameTiming, repeats } from './retime';
import type { CodedFrame, EncodePart, FrameCoder, SmartPlan } from './smart';

const toBytes = (x: AllowSharedBufferSource) =>
  ArrayBuffer.isView(x) ? new Uint8Array(x.buffer, x.byteOffset, x.byteLength) : new Uint8Array(x);

type Config = VideoEncoderConfig & { bitrateMode?: string };
/** Alacsony érték = jobb minőség. Ezen a szinten szemre nem különbözik az eredetitől. */
const QUANTIZER = { avc: 18, hevc: 20, vp9: 16 };

/** Pl. hvc1.1.6.L60.90 → ugyanaz, és ugyanaz a profil a képmérethez szükséges szinttel. */
export function hevcNames(source: string, width: number, height: number, framerate: number): string[] {
  const [, profile, flags, tier, level] = /^h\w+\.(\w+)\.(\w+)\.([LH])(\d+)/.exec(source) ?? [];
  if (!profile) return [source];
  const lowest = width * height * framerate > 3840 * 2160 * 31 ? 156 : width * height > 1920 * 1088 ? 153 : 123;
  return [source, `hvc1.${profile}.${flags}.${tier}${Math.max(Number(level), lowest)}.B0`];
}

/** Olyan beállítások, amiket az eredeti felvétel dekódolója is ért, a legjobbtól lefelé. */
async function candidates(track: InputVideoTrack, codec: SmartPlan['codec']): Promise<Config[]> {
  const source = (await track.getDecoderConfig())!;
  const stats = await track.computePacketStats(120);
  const width = await track.getCodedWidth();
  const height = await track.getCodedHeight();
  const framerate = Math.max(1, Math.round(stats.averagePacketRate));
  const bitrate = Math.round(Math.max(stats.averageBitrate * 1.5, width * height * framerate * 0.12, 1e6));

  let names = [source.codec];
  if (codec === 'avc') {
    const { profile, level } = parseAvcConfig(toBytes(source.description!));
    const lowest = width * height * framerate > 3840 * 2160 * 31 ? 0x34 : width * height > 1920 * 1088 ? 0x33 : 0x2a;
    const suffix = Math.max(level, lowest).toString(16).padStart(2, '0');
    const profiles = profile === 100 ? ['6400', '4d00', '42e0'] : profile === 77 ? ['4d00', '42e0'] : profile === 66 ? ['42e0'] : [];
    names = profiles.map((p) => `avc1.${p}${suffix}`);
  }
  if (codec === 'hevc') names = hevcNames(source.codec, width, height, framerate);
  return names.flatMap((name) => ['quantizer', 'variable'].map((bitrateMode) => ({
    codec: name, width, height, framerate, bitrate, bitrateMode,
    ...(codec === 'avc' && { avc: { format: 'avc' as const } }),
    ...(codec === 'hevc' && { hevc: { format: 'hevc' as const } }),
  }) as Config));
}

/** Ami a felvétel fölé kerül, a címeken kívül. */
export interface Overlays {
  reel?: InsertReel | null;
  ghosts?: GhostReel | null;
  covers?: readonly PlacedCover[];
}

/** A vágások körüli kockák újrakódolása a böngésző kódolójával, az eredeti felvétel folyamába illesztve. */
export class BrowserCoder implements FrameCoder {
  /** Az eredeti fejléc, kiegészítve; H.264-nél ezt kell a kész fájlba írni. */
  description: Uint8Array<ArrayBuffer> | undefined;
  private readonly encoder: VideoEncoder;
  private ready: CodedFrame[] = [];
  private failure: unknown = null;
  private started = false;
  private encoderDescription: Uint8Array | null = null;
  private merge: StreamMerge | null = null;
  /** A felvétel színleírása, kiegészítve: ezt kell a kódolónak minden kockánál látnia és megtartania. */
  colors: VideoColorSpaceInit = {};
  /** Hiányos volt az eredeti leírás, ezért a kockákat át kell címkézni. */
  private incomplete = false;
  /** Minden kockát ugyanúgy csomagolunk át, mert a dekódolt és a saját kocka itt más fejlécet adna. */
  private uniform = false;
  private rotation: Rotation = 0;
  private burner: TitleBurner | null = null;
  private reel: InsertReel | null = null;
  private ghosts: GhostReel | null = null;
  private visible = { width: 0, height: 0 };
  private canvas: OffscreenCanvasRenderingContext2D | null = null;

  private constructor(private readonly config: Config, private readonly codec: SmartPlan['codec'], private readonly original: VideoDecoderConfig) {
    this.encoder = new VideoEncoder({
      output: (chunk, meta) => {
        try {
          this.receive(chunk, meta);
        } catch (error) {
          this.failure ??= error;
        }
      },
      error: (error) => { this.failure ??= error; },
    });
    this.encoder.configure(config);
  }

  /** Null, ha nincs mit újrakódolni. Kipróbálja a szóba jövő beállításokat, és az első jót adja. */
  static async create(plan: SmartPlan, media: Map<string, OpenMedia>, titles: TitleRaster[] = [], { reel = null, ghosts = null, covers = [] }: Overlays = {}): Promise<BrowserCoder | null> {
    if (!plan.parts.some((p) => p.kind === 'encode')) return null;
    const track = media.get(plan.main)!.video;
    if (!(await track.canDecode())) throw new Unsupported('A böngésző nem tudja kicsomagolni a videót.');
    const original = (await track.getDecoderConfig())!;
    const foreign = new Set(plan.parts.flatMap((p) => (p.kind === 'encode' && p.convert ? [p.sourceId] : [])));
    if (foreign.size > 0 && /^h\w+\.[A-C]?2\.|^vp09\.0[23]/.test(original.codec)) {
      throw new Unsupported('10 bites videóhoz nem igazítható más felvétel.');
    }
    for (const id of foreign) {
      if (!(await media.get(id)!.video.canDecode())) throw new Unsupported('A böngésző nem tudja kicsomagolni az egyik videót.');
    }
    const sample = plan.parts.find((p) => p.sourceId === plan.main)!.from;
    let reason: unknown = new Unsupported('A böngésző nem tud ilyen videót kódolni.');
    /** Lesz-e a dekódolt kockák mellett saját összeállítású is: rárajzolt, vagy más felvételből átalakított. */
    const mixed = plan.painted || foreign.size > 0;
    // A WebKit a dekódolt kocka képkockaszámát is a fejlécbe írja, a saját összeállítású kockánál viszont nincs ilyen.
    const attempts = (await candidates(track, plan.codec)).flatMap((config) => (mixed ? [false, true] : [false]).map((uniform) => ({ config, uniform })));
    for (const { config, uniform } of attempts) {
      if (!(await VideoEncoder.isConfigSupported(config).catch(() => null))?.supported) continue;
      const coder = new BrowserCoder(config, plan.codec, original);
      coder.uniform = uniform;
      try {
        // Próbakocka: ebből derül ki a kódoló fejléce, amire a kész fájl elején már szükség van.
        for await (const frame of rawFrames(track, sample, sample + SAME)) {
          // Az illesztett kockák az eredeti felvétel színleírásával jelennek meg, tehát abban is kell kódolni őket.
          if (/^(RGB|BGR)/.test(frame.format ?? '')) throw new Unsupported('A dekódoló átalakítja a színeket.');
          if (plan.painted && !canBurn(frame.format)) throw new Unsupported('Ennek a felvételnek a képére itt nem lehet közvetlenül rajzolni.');
          const { width, height } = frame.visibleRect!;
          coder.visible = { width, height };
          const colors = knownColors(frame.colorSpace.toJSON());
          coder.colors = completeColors(colors, frame.codedWidth, frame.codedHeight);
          coder.incomplete = !colors.matrix || !colors.primaries || !colors.transfer;
          const own = mixed && frame.format ? await relabel(new VideoFrame(frame, { timestamp: frame.timestamp + 40_000 }), coder.colors) : null;
          coder.submit(coder.incomplete || uniform ? await relabel(frame, coder.colors) : frame, true);
          if (own) coder.submit(own, false);
        }
        coder.rotation = await track.getRotation();
        coder.reel = reel;
        coder.ghosts = ghosts;
        if (titles.length || reel || ghosts || covers.length) {
          coder.burner = new TitleBurner(titles, coder.colors, coder.visible.width, coder.visible.height, coder.rotation);
          coder.burner.covers = covers;
        }
        await coder.encoder.flush();
        coder.check();
        if (coder.ready.length === 0) throw new Unsupported('A vágási pont nem olvasható.');
        if (plan.codec !== 'vp9' && !coder.description) throw new Unsupported('A kódoló nem adott fejlécet.');
        coder.ready = [];
        coder.started = true;
        return coder;
      } catch (error) {
        coder.close();
        reason = error;
      }
    }
    throw reason;
  }

  private receive(chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata) {
    const description = meta?.decoderConfig?.description;
    if (this.codec !== 'vp9' && description) {
      const bytes = toBytes(description).slice();
      if (!this.encoderDescription) {
        // A kész fájl eleje már a próbakocka fejlécével íródott ki, később nem jöhet újabb.
        if (this.started) throw new Unsupported('A kódoló későn adott fejlécet.');
        this.encoderDescription = bytes;
        const original = toBytes(this.original.description!);
        this.merge = this.codec === 'avc' ? mergeAvc(parseAvcConfig(original), parseAvcConfig(bytes)) : mergeHevc(original, bytes);
        this.description = this.merge.description;
      } else if (!sameBytes(bytes, this.encoderDescription)) {
        throw new Unsupported('A kódoló menet közben beállítást váltott.');
      }
    }
    const colors = meta?.decoderConfig?.colorSpace;
    for (const key of ['fullRange', 'matrix', 'primaries', 'transfer'] as const) {
      const [a, b] = [this.colors[key], colors?.[key]];
      if (a != null && b != null && a !== b) throw new Unsupported(`A kódoló megváltoztatja a színeket (${key}).`);
    }
    let data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);
    if (this.codec !== 'vp9') {
      if (!this.merge) throw new Unsupported('A kódoló nem adott fejlécet.');
      data = this.merge.rewrite(data);
    }
    const timestamp = chunk.timestamp / 1e6;
    const last = this.ready[this.ready.length - 1];
    if (last && chunk.type !== 'key' && timestamp <= last.timestamp) throw new Unsupported('A kódoló felcserélte a kockákat.');
    this.ready.push({ data, type: chunk.type, timestamp, duration: (chunk.duration ?? 0) / 1e6 });
  }

  private submit(frame: VideoFrame, keyFrame: boolean) {
    const quantizer = QUANTIZER[this.codec];
    this.encoder.encode(frame, {
      keyFrame,
      ...(this.config.bitrateMode === 'quantizer' && { [this.codec]: { quantizer } }),
    } as VideoEncoderEncodeOptions);
    frame.close();
  }

  private check() {
    if (this.failure) throw this.failure;
  }

  private *take(): Generator<CodedFrame> {
    this.check();
    const ready = this.ready;
    this.ready = [];
    yield* ready;
  }

  /** A szakasz kockái, a széleken pontosan levágva, kódolásra készen. A hívónak kell lezárnia őket. */
  async *frames(track: InputVideoTrack, part: EncodePart): AsyncGenerator<VideoFrame, void, void> {
    for await (const frame of this.plainFrames(track, part)) {
      if (!this.burner) {
        yield frame;
        continue;
      }
      const time = part.outStart + frame.timestamp / 1e6 - part.from;
      const [width, height] = this.rotation % 180 === 0 ? [this.visible.width, this.visible.height] : [this.visible.height, this.visible.width];
      const under = [...(await this.ghosts?.rasters(time, width, height)) ?? [], ...(await this.reel?.rasters(time, width, height)) ?? []];
      yield await this.burner.apply(frame, time, under);
    }
  }

  private async *plainFrames(track: InputVideoTrack, { from, to, convert, speed, freeze }: EncodePart): AsyncGenerator<VideoFrame, void, void> {
    const place = frameTiming({ start: from, end: to, speed }, speed === 1 ? 0 : await frameRateOf(track));
    const timingsOf = (time: number, length: number) => {
      const timing = place(time, length);
      return (!timing ? [] : freeze ? repeats(timing) : [timing])
        .map(({ offset, duration }) => ({ timestamp: Math.round((from + offset) * 1e6), duration: Math.round(duration * 1e6) }));
    };
    if (!convert) {
      for await (const original of rawFrames(track, from, to)) {
        try {
          for (const timing of timingsOf(original.timestamp / 1e6, (original.duration ?? 0) / 1e6)) {
            const frame = new VideoFrame(original, timing);
            yield this.incomplete || this.uniform ? await relabel(frame, this.colors) : frame;
          }
        } finally {
          original.close();
        }
      }
      return;
    }

    const { width, height } = this.config;
    this.canvas ??= new OffscreenCanvas(width, height).getContext('2d', { alpha: false, willReadFrequently: true })!;
    const context = this.canvas;
    context.imageSmoothingQuality = 'high';
    // A felvétel elforgatva is tárolhatja a képet (álló telefon): az intrót ugyanúgy, fektetve kell beletenni.
    const sideways = this.rotation % 180 !== 0;
    const [shownWidth, shownHeight] = sideways ? [height, width] : [width, height];
    for await (const sample of new VideoSampleSink(track).samples(from, to)) {
      try {
        const timings = timingsOf(sample.timestamp, sample.duration);
        if (timings.length === 0) continue;
        const scale = Math.min(shownWidth / sample.displayWidth, shownHeight / sample.displayHeight);
        const [w, h] = [sample.displayWidth * scale, sample.displayHeight * scale];
        context.resetTransform();
        context.fillStyle = '#000';
        context.fillRect(0, 0, width, height);
        context.translate(width / 2, height / 2);
        context.rotate((-this.rotation * Math.PI) / 180);
        sample.draw(context, -w / 2, -h / 2, w, h);
        const { data } = context.getImageData(0, 0, width, height);
        const planes = toI420(data, width, height, this.colors);
        for (const timing of timings) {
          yield new VideoFrame(planes, { format: 'I420', codedWidth: width, codedHeight: height, colorSpace: this.colors, ...timing });
        }
      } finally {
        sample.close();
      }
    }
  }

  async *encode(track: InputVideoTrack, part: EncodePart): AsyncGenerator<CodedFrame, void, void> {
    let keyFrame = true;
    for await (const frame of this.frames(track, part)) {
      this.check();
      this.submit(frame, keyFrame);
      keyFrame = false;
      while (this.encoder.encodeQueueSize > 4 && !this.failure) {
        await new Promise((resolve) => this.encoder.addEventListener('dequeue', resolve, { once: true }));
      }
      yield* this.take();
    }
    await this.encoder.flush();
    yield* this.take();
  }

  close() {
    if (this.encoder.state !== 'closed') this.encoder.close();
  }
}

/** Apró lenyomat egy képkockáról, összehasonlításhoz. */
function signature(frame: VideoFrame): Uint8ClampedArray {
  const context = new OffscreenCanvas(32, 18).getContext('2d', { willReadFrequently: true })!;
  context.drawImage(frame, 0, 0, 32, 18);
  return context.getImageData(0, 0, 32, 18).data;
}
/** Átlagos eltérés színcsatornánként, 0–255. */
const difference = (a: Uint8ClampedArray, b: Uint8ClampedArray) =>
  a.reduce((sum, v, i) => (i % 4 === 3 ? sum : sum + Math.abs(v - b[i])), 0) / (a.length * 0.75);

interface Chunk {
  data: Uint8Array;
  type: 'key' | 'delta';
}

/** A csomagok dekódolva, kockánként egy lenyomattal, megjelenítési sorrendben. */
async function play(config: VideoDecoderConfig, chunks: Chunk[]): Promise<Uint8ClampedArray[]> {
  const shown: Uint8ClampedArray[] = [];
  let failure: unknown = null;
  const decoder = new VideoDecoder({
    output: (frame) => {
      shown.push(signature(frame));
      frame.close();
    },
    error: (error) => { failure = error; },
  });
  try {
    decoder.configure(config);
    for (const [i, { data, type }] of chunks.entries()) {
      while (decoder.decodeQueueSize > 8 && !failure) await new Promise((resolve) => setTimeout(resolve, 2));
      if (failure) break;
      decoder.decode(new EncodedVideoChunk({ data, type, timestamp: i * 33_333 }));
    }
    if (!failure) await decoder.flush();
    if (failure) throw failure;
    return shown;
  } finally {
    if (decoder.state !== 'closed') decoder.close();
  }
}

/** Ennyi másolt csomagot biztosan kipróbálunk. */
const SHORT_PROBE = 8;
/** Nyílt GOP-nál a következő kulcskockáig is elmegyünk, ha nincs messzebb ennél. */
const LONG_PROBE = 150;

/** A másolt rész eleje. Nyílt GOP-ú felvételnél a következő kulcskockán túlig, mert ott a legkényesebb a dekódolás. */
async function copiedStart(track: InputVideoTrack, from: number, stop: number): Promise<Chunk[]> {
  const sink = new EncodedPacketSink(track);
  const start = (await sink.getKeyPacket(from + 1e-6))!;
  const packets: Chunk[] = [];
  let key: number | null = null;
  let open = false;
  for await (const packet of sink.packets(start)) {
    if (packet.sequenceNumber >= stop || packets.length > LONG_PROBE) break;
    if (packet.timestamp < start.timestamp) continue;
    if (key !== null) {
      if (packet.timestamp > key) break;
      open = true;
    }
    packets.push({ type: packet.type, data: packet.data });
    if (packet.type === 'key' && packets.length > 1) key ??= packet.timestamp;
  }
  return open && packets.length <= LONG_PROBE ? packets : packets.slice(0, SHORT_PROBE);
}

/**
 * Önellenőrzés ezen az eszközön: egy vágás körüli pár kockát lekódol, az eredeti csomagokkal együtt
 * visszajátssza, és megnézi, hogy minden kocka megjön-e, és ugyanúgy néz-e ki. Hibánál kivételt dob.
 */
export async function probeSmart(plan: SmartPlan, media: Map<string, OpenMedia>): Promise<void> {
  const coder = await BrowserCoder.create(plan, media);
  if (!coder) return;
  try {
    const index = plan.parts.findIndex((p, i) => p.kind === 'encode' && plan.parts[i + 1]?.kind === 'copy');
    const part = plan.parts[index < 0 ? plan.parts.findIndex((p) => p.kind === 'encode') : index];
    if (part.kind !== 'encode') return;
    const track = media.get(part.sourceId)!.video;
    // Az összehasonlításhoz a visszajátszott kockák is ugyanazt a színleírást kapják.
    const config = { ...(await media.get(plan.main)!.video.getDecoderConfig())!, colorSpace: coder.colors };
    const end = { ...part, from: Math.max(part.from, part.to - 0.15 * part.speed) };

    const wanted: Uint8ClampedArray[] = [];
    for await (const frame of coder.frames(track, end)) {
      wanted.push(signature(frame));
      frame.close();
    }
    const coded: CodedFrame[] = [];
    for await (const frame of coder.encode(track, end)) coded.push(frame);
    if (coded.length !== wanted.length) throw new Unsupported('A kódoló kockát hagyott ki.');

    const next = plan.parts[index + 1];
    const copied = index >= 0 && next.kind === 'copy'
      ? await copiedStart(media.get(next.sourceId)!.video, next.from, next.stop) : [];
    const joined = copied.map((chunk, i) => (i === 0 && plan.codec === 'hevc' ? { ...chunk, data: hevcRestart(chunk.data, 4) } : chunk));

    // Mindkét váltást kipróbáljuk: újrakódoltról eredetire, és vissza. A másolt részt önmagában is lejátsszuk.
    const expected = [...wanted, ...(copied.length ? [...await play(config, copied), ...wanted] : [])];
    const shown = await play({ ...config, ...(coder.description && { description: coder.description }) }, [...coded, ...joined, ...(copied.length ? coded : [])]);
    if (shown.length !== expected.length || shown.length !== coded.length * (copied.length ? 2 : 1) + copied.length) {
      throw new Unsupported('Az illesztésnél kocka veszne el.');
    }
    if (expected.some((e, i) => difference(e, shown[i]) > 3)) throw new Unsupported('Az illesztés körül más lenne a kép.');
  } finally {
    coder.close();
  }
}
