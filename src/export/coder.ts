import { EncodedPacketSink, type InputVideoTrack } from 'mediabunny';
import { Unsupported, mergeAvc, parseAvcConfig, type AvcMerge } from '../bitstream/avc';
import { rawFrames } from '../media/frames';
import type { OpenMedia } from '../media/open';
import { sameBytes } from './fastPlan';
import { SAME, type CodedFrame, type FrameCoder, type SmartPlan } from './smart';

const toBytes = (x: AllowSharedBufferSource) =>
  ArrayBuffer.isView(x) ? new Uint8Array(x.buffer, x.byteOffset, x.byteLength) : new Uint8Array(x);

type Config = VideoEncoderConfig & { bitrateMode?: string };
/** Alacsony érték = jobb minőség. Ezen a szinten szemre nem különbözik az eredetitől. */
const QUANTIZER = { avc: 18, vp9: 16 };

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
  return names.flatMap((name) => ['quantizer', 'variable'].map((bitrateMode) => ({
    codec: name, width, height, framerate, bitrate, bitrateMode,
    ...(codec === 'avc' && { avc: { format: 'avc' as const } }),
  }) as Config));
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
  private merge: AvcMerge | null = null;
  private colors: VideoColorSpaceInit | null = null;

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
  static async create(plan: SmartPlan, media: Map<string, OpenMedia>): Promise<BrowserCoder | null> {
    const part = plan.parts.find((p) => p.kind === 'encode');
    if (!part) return null;
    const track = media.get(part.sourceId)!.video;
    if (!(await track.canDecode())) throw new Unsupported('A böngésző nem tudja kicsomagolni a videót.');
    const original = (await track.getDecoderConfig())!;
    let reason: unknown = new Unsupported('A böngésző nem tud ilyen videót kódolni.');
    for (const config of await candidates(track, plan.codec)) {
      if (!(await VideoEncoder.isConfigSupported(config).catch(() => null))?.supported) continue;
      const coder = new BrowserCoder(config, plan.codec, original);
      try {
        // Próbakocka: ebből derül ki a kódoló fejléce, amire a kész fájl elején már szükség van.
        for await (const frame of rawFrames(track, part.from, part.from + SAME)) {
          // Az illesztett kockák az eredeti felvétel színleírásával jelennek meg, tehát abban is kell kódolni őket.
          if (/^(RGB|BGR)/.test(frame.format ?? '')) throw new Unsupported('A dekódoló átalakítja a színeket.');
          coder.colors = frame.colorSpace.toJSON();
          coder.submit(frame, true);
        }
        await coder.encoder.flush();
        coder.check();
        if (coder.ready.length === 0) throw new Unsupported('A vágási pont nem olvasható.');
        if (plan.codec === 'avc' && !coder.description) throw new Unsupported('A kódoló nem adott fejlécet.');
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
    if (this.codec === 'avc' && description) {
      const bytes = toBytes(description).slice();
      if (!this.encoderDescription) {
        // A kész fájl eleje már a próbakocka fejlécével íródott ki, később nem jöhet újabb.
        if (this.started) throw new Unsupported('A kódoló későn adott fejlécet.');
        this.encoderDescription = bytes;
        this.merge = mergeAvc(parseAvcConfig(toBytes(this.original.description!)), parseAvcConfig(bytes));
        this.description = this.merge.description;
      } else if (!sameBytes(bytes, this.encoderDescription)) {
        throw new Unsupported('A kódoló menet közben beállítást váltott.');
      }
    }
    const colors = meta?.decoderConfig?.colorSpace;
    for (const key of ['fullRange', 'matrix', 'primaries', 'transfer'] as const) {
      const [a, b] = [this.colors?.[key], colors?.[key]];
      if (a != null && b != null && a !== b) throw new Unsupported(`A kódoló megváltoztatja a színeket (${key}).`);
    }
    let data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);
    if (this.codec === 'avc') {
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

  async *encode(track: InputVideoTrack, from: number, to: number): AsyncGenerator<CodedFrame, void, void> {
    let keyFrame = true;
    for await (const original of rawFrames(track, from, to)) {
      const time = original.timestamp / 1e6;
      const length = (original.duration ?? 0) / 1e6;
      const start = Math.max(time, from);
      const end = Math.min(time + length, to);
      if (to - start < SAME || (length > 0 && end - start < SAME)) {
        original.close();
        continue;
      }
      const frame = new VideoFrame(original, { timestamp: Math.round(start * 1e6), duration: Math.round(Math.max(end - start, 0) * 1e6) });
      original.close();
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
    const from = Math.max(part.from, part.to - 0.15);

    const expected: Uint8ClampedArray[] = [];
    for await (const frame of rawFrames(track, from, part.to)) {
      const time = frame.timestamp / 1e6;
      if (part.to - Math.max(time, from) >= SAME && time + (frame.duration ?? 0) / 1e6 - from >= SAME) expected.push(signature(frame));
      frame.close();
    }
    const coded: CodedFrame[] = [];
    for await (const frame of coder.encode(track, from, part.to)) coded.push(frame);

    const copied: { data: Uint8Array; type: 'key' | 'delta' }[] = [];
    const next = plan.parts[index + 1];
    if (index >= 0 && next.kind === 'copy') {
      const sink = new EncodedPacketSink(media.get(next.sourceId)!.video);
      const start = await sink.getKeyPacket(next.from + 1e-6);
      for await (const packet of sink.packets(start!)) {
        if (packet.sequenceNumber >= next.stop || copied.length === 8) break;
        copied.push(packet);
      }
    }

    // Mindkét váltást kipróbáljuk: újrakódoltról eredetire, és vissza.
    const chunks = [...coded, ...copied, ...(copied.length ? coded : [])];
    const shown: Uint8ClampedArray[] = [];
    let failure: unknown = null;
    const decoder = new VideoDecoder({
      output: (frame) => {
        shown.push(signature(frame));
        frame.close();
      },
      error: (error) => { failure = error; },
    });
    decoder.configure({ ...(await track.getDecoderConfig())!, ...(coder.description && { description: coder.description }) });
    chunks.forEach(({ data, type }, i) => decoder.decode(new EncodedVideoChunk({ data, type, timestamp: i * 33_333 })));
    await decoder.flush();
    if (decoder.state !== 'closed') decoder.close();
    if (failure) throw failure;

    const n = expected.length;
    if (coded.length !== n || shown.length !== chunks.length) throw new Unsupported('Az illesztésnél kocka veszne el.');
    const pairs = [...expected.map((e, i) => [e, shown[i]]), ...(copied.length ? expected.map((e, i) => [e, shown[n + copied.length + i]]) : [])];
    if (pairs.some(([a, b]) => difference(a, b) > 3)) throw new Unsupported('Az újrakódolt kockák színe eltérne.');
  } finally {
    coder.close();
  }
}
