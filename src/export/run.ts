import type { PathRun } from '../model/path';
import { retimer } from '../model/retimer';
import {
  EncodedPacketSink, EncodedVideoPacketSource, Mp4OutputFormat, Output, Quality, VideoSampleSink, VideoSampleSource,
  getFirstEncodableVideoCodec, type InputVideoTrack, type Target, type VideoSample,
} from 'mediabunny';
import { isEnhancing, type Enhance } from '../audio/enhance';
import type { SoundJob } from '../audio/mix';
import type { Range } from '../audio/silence';
import { placeSound, soundDuration, withBridges, type PlacedSegment } from '../audio/pcm';
import { hevcRestart } from '../bitstream/hevc';
import type { OpenMedia } from '../media/open';
import type { Segment } from '../model/types';
import { copyAudio, encodeAudio, type AudioOutput, type MusicTrack } from './audio';
import { analyzePicture } from '../picture/analyze';
import { NEUTRAL } from '../picture/correction';
import { PictureRenderer, WHOLE } from '../picture/renderer';
import type { PlacedCover } from '../model/covers';
import { cropAt, cropWindow, type Crop } from '../model/shorts';
import { coverCanvas, coversAt } from '../picture/covers';
import { splitPainted } from '../model/titles';
import { drawTitles, toImage, type TitleRaster } from '../picture/titles';
import { IDENTITY, combineGrades, inverseGrade, type Matrix34 } from '../model/grade';
import { gradedLook, lookOf, type Look } from '../model/looks';
import { GrainCleaner, type GrainStrength } from '../picture/grain';
import { SplitReel, type SplitJob } from './split';
import { WHOLE_VIEW, combine, isWhole, viewMatrix } from '../model/view';
import { focusView, type PlacedMove } from '../model/focus';
import { warpTime, type WarpKind } from '../model/warp';
import { drawBar, type ProgressBar } from '../picture/bar';
import { drawStamp } from '../picture/stamp';
import { drawWave } from '../picture/wave';
import { moveLevels, type SoundWave } from '../model/wave';
import { hdrPainter, type HdrPainter } from '../picture/hdr';
import { drawFitted, hasBars } from '../picture/fill';
import { behindMotion } from '../picture/behind';
import { MattePainter, type MatteBack } from '../picture/matte';
import { unpackMatte, type PackedMatte } from '../matte/pack';
import { KeyPainter, type KeySettings } from '../picture/key';
import { nudgeAt, nudgeMatrix, type Nudge } from '../picture/steady';
import { drawMoved, drawView } from '../picture/view';
import { ZOOM, zoomPlan, zoomWindow, type Zoom } from '../model/zoom';
import { planAudio, planFast } from './fastPlan';
import { frameRateOf, frameTiming, repeats } from './retime';
import { exportSmooth, type SmoothJob } from './smooth';
import { BrowserCoder } from './coder';
import { GhostReel, InsertReel, type GhostJob, type InsertJob } from './reel';
import { ownColors } from './colors';
import { planSmart, smartPackets } from './smart';
import { snapSegments } from './snap';

export interface WaveJob {
  look: SoundWave;
  levels: Uint8Array;
}

export interface PreciseSettings {
  width: number;
  height: number;
  bitrate: number;
  /** A hang adatsebessége, ha szorít a hely. */
  audioBitrate?: number;
  /** Shorts: a kép kitölti az álló keretet, a szélei lemaradnak. */
  crop?: Crop | null;
  /** Ennyi másodpercenként legyen kulcskocka; alapból kettő. */
  keyFrames?: number;
}

export interface RunOptions {
  segments: Segment[];
  media: Map<string, OpenMedia>;
  target: Target;
  /** null = gyors mód (csomagmásolás), különben újrakódolás. */
  precise: PreciseSettings | null;
  /** Visszafelé, hang nélkül; újrakódolással. */
  reverse?: boolean;
  /** Remegés elsimítása: kockánkénti igazítás a felvétel idejében, és a hozzá tartozó nagyítás. */
  steady?: SteadyJob | null;
  /** Zöld háttér cseréje. */
  key?: KeyJob | null;
  /** Ráközelítések egy-egy részletre. */
  focuses?: PlacedMove[];
  /** Mozgó hanghullám, a kész videó hangerejével. */
  wave?: WaveJob | null;
  /** A más alakú darabok szélén a kép elmosott mása legyen fekete sáv helyett. */
  blurEdges?: boolean;
  /** Haladásjelző csík. */
  bar?: ProgressBar | null;
  /** Nézőpéldány: az idő a képre írva. */
  stamp?: boolean;
  /** Fokozatos tempóváltás, hang nélkül; az új időzítéssel kódolja újra. */
  warp?: WarpKind;
  /** Sima lassítás köztes kockákkal; csak egyetlen, néma darabnál. */
  smooth?: SmoothJob;
  /** Csak a hang, kép nélkül. */
  soundOnly?: boolean;
  /** Az ember mögötti háttér elmosása vagy cseréje. */
  matte?: MatteJob | null;
  /** Szöveg a beszélő mögött. */
  behind?: BehindJob | null;
  /** Szemcsés kép tisztítása. */
  grain?: GrainStrength | null;
  /** Osztott képernyő. */
  split?: SplitJob | null;
  /** Felvételenként az összeszínezés mátrixa. */
  grades?: Record<string, Matrix34> | null;
  /** Okos mentés: csak a vágások körüli kockákat kódolja újra, a többit másolja. */
  smart?: boolean;
  enhance?: Enhance | null;
  music?: MusicTrack | null;
  /** Címek képei a kimenet méretében. */
  titles?: TitleRaster[];
  /** Videók és fotók a kép fölött. */
  inserts?: InsertJob[];
  /** Átúszások. */
  ghosts?: GhostJob[];
  /** Kitakart részletek a felvételen. */
  covers?: PlacedCover[];
  /** Hangok a videó hangja mellett. */
  sounds?: SoundJob[];
  /** Mikor beszélnek, ha ezt nem a felvételekből kell megtudni. */
  speech?: Range[];
  /** Automatikus képjavítás; csak újrakódoláskor lehetséges. */
  picture?: boolean;
  /** Vágások elrejtése váltakozó ráközelítéssel; ez is újrakódolással jár. */
  zoom?: Zoom | null;
  /** Színstílus; ez is újrakódolással jár. */
  look?: string | null;
  onProgress?: (done: number, total: number) => void;
  /** A kép és a hang elemzése a mentés előtt, 0 és 1 között. */
  onAnalysis?: (step: 'picture' | 'sound', ratio: number) => void;
  signal?: AbortSignal;
}

export interface SteadyJob {
  plan: Nudge[];
  zoom: number;
}

export interface MatteJob {
  /** Kockánként a maszk, a felvétel idejében. */
  mattes: PackedMatte[];
  width: number;
  height: number;
  back: MatteBack;
}

/** A szöveg képe teljes méretben, és a maszkok a felvétel idejében. */
export interface BehindJob {
  mattes: PackedMatte[];
  width: number;
  height: number;
  image: ImageBitmap;
  length: number;
}

export type { SplitJob };

export interface KeyJob extends KeySettings {
  back: ImageBitmap;
}

/** Ennyivel járhat a hang a kép előtt. */
const AUDIO_LEAD = 0.5;

/** Minden, ami az idővonalhoz van igazítva, a képkockákhoz igazított vágások szerint. */
function inFinalTime({ titles, inserts, ghosts, covers, sounds, speech, focuses, wave, precise }: RunOptions, at: (time: number) => number): Partial<RunOptions> {
  const move = <T extends Range>(item: T): T => ({ ...item, from: at(item.from), to: at(item.to) });
  const spots = <T extends { at: number }>(list: readonly T[]) => list.map((spot) => ({ ...spot, at: at(spot.at) }));
  const paths = (path: readonly PathRun[]) => path.map((run) => ({ ...move(run), points: spots(run.points) }));
  return {
    titles: titles?.map((t) => ({ ...move(t), ...(t.track && { track: spots(t.track) }) })),
    inserts: inserts?.map(move), sounds: sounds?.map(move), speech: speech?.map(move), focuses: focuses?.map(move),
    ghosts: ghosts?.map((g) => ({ ...move(g), coverAt: at(g.coverAt) })),
    covers: covers?.map((c) => ({ ...move(c), path: paths(c.path) })),
    wave: wave && { ...wave, levels: moveLevels(wave.levels, at) },
    precise: precise && { ...precise, ...(precise.crop?.path && { crop: { ...precise.crop, path: paths(precise.crop.path) } }) },
  };
}

export async function runExport(requested: RunOptions): Promise<void> {
  const segments = await snapSegments(requested.segments, requested.media);
  const options = { ...requested, ...inFinalTime(requested, retimer(requested.segments, segments)), segments };
  const output = new Output({ format: new Mp4OutputFormat(), target: options.target });
  try {
    if (options.soundOnly) await exportSound(output, options);
    else if (options.smooth && options.precise) await smoothly(output, options, options.smooth, options.precise);
    else if (options.precise) await exportPrecise(output, options, options.precise);
    else if (options.smart) await exportSmart(output, options);
    else await exportFast(output, options);
    options.signal?.throwIfAborted();
    await output.finalize();
  } catch (error) {
    if (output.state !== 'finalized' && output.state !== 'canceled') await output.cancel().catch(() => {});
    throw error;
  }
}

/** A hangot addig viszi előre, hogy a kép mögött ne maradjon le. */
function audioFollower(audio: AudioOutput | null) {
  let position = 0;
  let done = audio === null;
  return async (until: number) => {
    while (!done && position < until) {
      const step = await audio!.pump.next();
      if (step.done) {
        done = true;
        audio!.source.close();
      } else {
        position = step.value;
      }
    }
  };
}

/** A hang újrakódolva, a kért javításokkal és háttérzenével. */
const renderAudio = (sound: PlacedSegment[], { media, enhance, music, sounds, speech, onAnalysis, signal, precise }: RunOptions) =>
  encodeAudio(withBridges(sound), media, enhance, { onProgress: (ratio) => onAnalysis?.('sound', ratio), signal }, music, sounds, precise?.audioBitrate, speech);

/** Van-e a videóén kívül más hang is. */
const hasExtraSound = ({ music, sounds }: RunOptions) => !!music || !!sounds?.length;

async function exportSound(output: Output, options: RunOptions) {
  const placed = placeSound(options.segments);
  const audio = await renderAudio(placed, options);
  output.addAudioTrack(audio.source);
  await output.start();
  for await (const position of audio.pump) {
    options.signal?.throwIfAborted();
    options.onProgress?.(position, soundDuration(placed));
  }
  audio.source.close();
}

async function exportFast(output: Output, options: RunOptions) {
  const { segments, media, onProgress, signal } = options;
  const result = await planFast(segments, media);
  if (!result.ok) throw new Error(result.reason);
  const { plan } = result;

  const first = media.get(segments[0].sourceId)!.video;
  const video = new EncodedVideoPacketSource((await first.getCodec())!);
  output.addVideoTrack(video, { rotation: await first.getRotation() });
  const audio = plan.audio === 'none' && !hasExtraSound(options) ? null
    : plan.audio === 'copy' && !isEnhancing(options.enhance) && !hasExtraSound(options) ? await copyAudio(plan.sound, media)
      : await renderAudio(plan.sound, options);
  if (audio) output.addAudioTrack(audio.source);
  await output.start();

  const follow = audioFollower(audio);
  let meta: EncodedVideoChunkMetadata | undefined = { decoderConfig: (await first.getDecoderConfig())! };
  const hevc = (await first.getCodec()) === 'hevc';
  for (const run of plan.runs) {
    const sink = new EncodedPacketSink(media.get(run.sourceId)!.video);
    const startPacket = await sink.getKeyPacket(run.start + 1e-6);
    if (!startPacket) throw new Error('A vágási pont nem olvasható.');
    for await (const packet of sink.packets(startPacket)) {
      signal?.throwIfAborted();
      if (packet.sequenceNumber > run.lastSequence) break;
      if (packet.timestamp < run.start) continue; // nyílt GOP bevezető kockái
      const timestamp = run.outStart + packet.timestamp - run.start;
      await follow(timestamp + AUDIO_LEAD);
      const restart = hevc && packet.sequenceNumber === startPacket.sequenceNumber;
      await video.add(packet.clone({ timestamp, ...(restart && { data: hevcRestart(packet.data, 4) }) }), meta);
      meta = undefined;
      onProgress?.(timestamp, plan.duration);
    }
  }
  video.close();
  await follow(Infinity);
}

async function exportSmart(output: Output, options: RunOptions) {
  const { segments, media, onProgress, signal } = options;
  const titles = options.titles ?? [];
  const inserts = options.inserts ?? [];
  const fades = options.ghosts ?? [];
  const covers = options.covers ?? [];
  // A hang az eredeti szakaszokkal megy: a címek határán nincs benne vágás.
  const plan = await planSmart(await snapSegments(splitPainted(segments, [...titles, ...inserts, ...covers, ...fades]), media), media);
  const reel = inserts.length ? new InsertReel(inserts) : null;
  const ghosts = fades.length ? new GhostReel(fades, covers) : null;
  const coder = await BrowserCoder.create(plan, media, titles, { reel, ghosts, covers });
  try {
    const track = media.get(plan.main)!.video;
    const video = new EncodedVideoPacketSource(plan.codec);
    output.addVideoTrack(video, { rotation: await track.getRotation() });

    const sound = placeSound(segments);
    const planned = await planAudio(segments, media);
    // Az illesztéseknél a másolt hang kattanhat, ezért ha lehet, újrakódoljuk, átúsztatással.
    const copy = planned === 'copy' && !isEnhancing(options.enhance) && !hasExtraSound(options)
      && (sound.length === 1 || typeof AudioDecoder === 'undefined');
    const audio = planned === 'none' && !hasExtraSound(options) ? null : copy ? await copyAudio(sound, media) : await renderAudio(sound, options);
    if (audio) output.addAudioTrack(audio.source);
    await output.start();

    const follow = audioFollower(audio);
    let meta: EncodedVideoChunkMetadata | undefined = {
      decoderConfig: { ...(await track.getDecoderConfig())!, ...(coder?.description && { description: coder.description }) },
    };
    for await (const packet of smartPackets(plan, media, coder)) {
      signal?.throwIfAborted();
      await follow(packet.timestamp + AUDIO_LEAD);
      await video.add(packet, meta);
      meta = undefined;
      onProgress?.(packet.timestamp, plan.duration);
    }
    video.close();
    await follow(Infinity);
  } finally {
    coder?.close();
    await reel?.close();
    await ghosts?.close();
  }
}

/** Ennyi kibontott kép lehet egyszerre a memóriában, bájtban. */
const HELD = 300e6;

/** Egy szakasz képkockái hátulról előre. Darabonként bontja ki, hogy 4K-ban is elférjen a memóriában. */
async function* backwards(track: InputVideoTrack, start: number, end: number): AsyncGenerator<VideoSample, void, void> {
  const times: number[] = [];
  const packets = new EncodedPacketSink(track);
  const first = await packets.getKeyPacket(start + 1e-6, { metadataOnly: true }) ?? await packets.getFirstPacket({ metadataOnly: true });
  if (!first) return;
  for await (const packet of packets.packets(first, undefined, { metadataOnly: true })) {
    if (packet.timestamp >= start - 1e-3 && packet.timestamp < end - 1e-3) times.push(packet.timestamp);
    // B-kockáknál a tárolás sorrendje eltér, ezért a vége után még nézünk egy keveset.
    if (packet.timestamp > end + 1) break;
  }
  times.sort((a, b) => a - b);
  const size = (await track.getCodedWidth()) * (await track.getCodedHeight()) * 1.5;
  const count = Math.max(4, Math.min(90, Math.floor(HELD / size)));
  const sink = new VideoSampleSink(track);
  for (let to = times.length; to > 0; to -= count) {
    const part = times.slice(Math.max(0, to - count), to);
    const held: VideoSample[] = [];
    for await (const sample of sink.samples(part[0], to < times.length ? times[to] - 1e-4 : end)) held.push(sample);
    try {
      while (held.length) yield held.pop()!;
    } finally {
      held.forEach((sample) => sample.close());
    }
  }
}

async function smoothly(output: Output, { segments: [segment], media, onProgress, signal }: RunOptions, job: SmoothJob, { bitrate }: PreciseSettings) {
  await exportSmooth(output, media.get(segment.sourceId)!.video, { start: segment.in, end: segment.out }, job, bitrate, (done, total) => onProgress?.(done, total), signal);
}

async function exportPrecise(output: Output, options: RunOptions, settings: PreciseSettings) {
  const { segments, media, onProgress, signal } = options;
  const placed = placeSound(segments);
  const duration = soundDuration(placed);
  const { width, height, bitrate, crop } = settings;

  // Ha minden forrás pont akkora, mint a kimenet, a kockák érintetlenül mehetnek a kódolóba.
  let transform = false;
  for (const id of new Set(segments.map((s) => s.sourceId))) {
    const { video } = media.get(id)!;
    if (!(await video.canDecode())) {
      throw new Error('Ezt a videóformátumot ez a böngésző nem tudja kicsomagolni. Próbáld a gyors mentést vagy egy másik böngészőt.');
    }
    transform ||= (await video.getRotation()) !== 0
      || (await video.getCodedWidth()) !== width
      || (await video.getCodedHeight()) !== height
      || (await video.hasHighDynamicRange());
  }

  const quality = new Quality({ bitrate });
  const codec = await getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width, height, quality });
  if (!codec) throw new Error('Ezt a felbontást ez az eszköz nem tudja kódolni. Válassz kisebbet.');
  const correction = options.picture
    ? await analyzePicture(placed, media, { onProgress: (ratio) => options.onAnalysis?.('picture', ratio), signal }) : null;
  const zoomed = options.zoom?.on ? zoomPlan(segments) : null;
  const view = zoomed?.includes(true) ? zoomWindow(options.zoom!) : null;
  // Minden kocka ugyanazon az úton megy, a nem közelítettek is, különben a váltásnál kicsit más lenne a színük.
  // Álló kivágásnál a keret és a közelítés egy lépésben, közvetlenül az eredeti kockából készül.
  const portrait = crop ? new OffscreenCanvas(width, height).getContext('2d', { alpha: false })! : null;
  if (portrait) portrait.imageSmoothingQuality = 'high';
  const look = lookOf(options.look ?? null);
  const grades = options.grades && Object.keys(options.grades).length > 0 ? options.grades : null;
  /** Darabonként a színstílus és az összeszínezés együtt. */
  const styles = new Map<string, Look | null>();
  const styleOf = ({ sourceId, fixed }: PlacedSegment): Look | null => {
    if (fixed) return null;
    const grade = grades?.[sourceId];
    if (!grade) return look;
    if (!styles.has(sourceId)) styles.set(sourceId, gradedLook(look, grade, sourceId));
    return styles.get(sourceId)!;
  };
  const renderer = correction || look || grades || (view && !portrait) ? new PictureRenderer(width, height) : null;
  const { steady, key, matte, grain, split, behind } = options;
  let matter: MattePainter | null = null;
  let cleaner: GrainCleaner | null = null;
  const parts = split ? new SplitReel(split, duration) : null;
  let recolorer: PictureRenderer | null = null;
  const focuses = options.focuses ?? [];
  const ratios = new Map<string, number>();
  if (options.blurEdges && !crop) {
    for (const { sourceId } of segments) {
      const { video } = media.get(sourceId)!;
      const ratio = (await video.getDisplayWidth()) / (await video.getDisplayHeight());
      if (hasBars(ratio, width, height)) ratios.set(sourceId, ratio);
    }
  }
  const framed = !!steady || !!key || !!matte || !!grain || !!split || !!behind || focuses.length > 0 || ratios.size > 0 || !!crop?.fit || segments.some((s) => s.view && !isWhole(s.view));
  let keyer: KeyPainter | null = null;
  const titles = (options.titles ?? []).map((raster) => ({ from: raster.from, to: raster.to, still: raster.still, pop: raster.pop, grow: raster.grow, track: raster.track, image: toImage(raster) }));
  const reel = options.inserts?.length ? new InsertReel(options.inserts) : null;
  const bar = options.bar ?? null;
  const wave = options.wave ?? null;
  const paper = titles.length || reel || bar || wave || options.stamp ? new OffscreenCanvas(width, height).getContext('2d', { alpha: false })! : null;
  let part = 0;
  const covers = options.covers ?? [];
  const ghosts = options.ghosts?.length ? new GhostReel(options.ghosts, covers) : null;
  /** HDR-felvételek javítása: a böngésző átalakítása után túl sötétek volnának. */
  const lifts = new Map<string, HdrPainter>();
  for (const id of new Set(segments.map((s) => s.sourceId))) {
    const painter = await hdrPainter(media.get(id)!.video);
    if (painter) lifts.set(id, painter);
  }
  let plain: OffscreenCanvasRenderingContext2D | null = null;
  let straight: OffscreenCanvasRenderingContext2D | null = null;
  let blurred: OffscreenCanvasRenderingContext2D | null = null;
  /** A kitakarás és az átúszás a felvételhez tartozik, ezért még a kivágás és a közelítés előtt kerül rá. Ha van ilyen, minden kocka ezen az úton megy. */
  const cover = async (sample: VideoSample): Promise<OffscreenCanvas | null> => {
    while (part < placed.length - 1 && placed[part + 1].outStart <= sample.timestamp + 1e-4) part++;
    if (covers.length === 0 && !ghosts && !framed && lifts.size === 0) return null;
    const { displayWidth: w, displayHeight: h } = sample;
    if (plain?.canvas.width !== w || plain.canvas.height !== h) plain = new OffscreenCanvas(w, h).getContext('2d', { alpha: false })!;
    sample.draw(plain, 0, 0, w, h);
    lifts.get(placed[part].sourceId)?.apply(plain);
    const ratio = ratios.get(placed[part].sourceId);
    if (ratio) {
      if (blurred?.canvas.width !== w || blurred.canvas.height !== h) blurred = new OffscreenCanvas(w, h).getContext('2d', { alpha: false })!;
      drawFitted(blurred, plain.canvas, w, h, w, h, ratio);
      plain.drawImage(blurred.canvas, 0, 0);
    }
    coverCanvas(plain, coversAt(covers, sample.timestamp, w, h));
    await ghosts?.draw(plain, sample.timestamp, w, h, !grades ? undefined : (image, sourceId) => {
      const [here, there] = [grades[placed[part].sourceId] ?? IDENTITY, grades[sourceId] ?? IDENTITY];
      if (here === there) return image;
      recolorer ??= new PictureRenderer(w, h);
      return recolorer.draw(image, NEUTRAL, WHOLE, { id: '', name: '', matrix: combineGrades(inverseGrade(here), there) });
    });
    if (!framed) return plain.canvas;
    if (grain) return (cleaner ??= new GrainCleaner(w, h, grain)).draw(plain.canvas);
    if (straight?.canvas.width !== w || straight.canvas.height !== h) straight = new OffscreenCanvas(w, h).getContext('2d', { alpha: false })!;
    if (steady) {
      const { start, outStart } = placed[part];
      drawMoved(straight, plain.canvas, nudgeMatrix(nudgeAt(steady.plan, start + sample.timestamp - outStart), steady.zoom, w, h), w, h);
    } else {
      const near = focusView(focuses, sample.timestamp);
      const own = placed[part].view;
      if (near) drawMoved(straight, plain.canvas, combine(viewMatrix(near, w, h), viewMatrix(own ?? WHOLE_VIEW, w, h)), w, h);
      else drawView(straight, plain.canvas, own, w, h);
    }
    if (parts) {
      plain.drawImage(straight.canvas, 0, 0);
      await parts.draw(straight, plain.canvas, sample.timestamp, w, h);
      return straight.canvas;
    }
    if (behind) {
      const { start, outStart } = placed[part];
      const since = sample.timestamp - outStart;
      const { alpha, drop } = behindMotion(since, behind.length);
      matter ??= new MattePainter(w, h, { kind: 'live' });
      plain.drawImage(straight.canvas, 0, 0);
      plain.globalAlpha = alpha;
      plain.drawImage(behind.image, 0, drop * h);
      plain.globalAlpha = 1;
      return matter.draw(straight.canvas, await unpackMatte(nudgeAt(behind.mattes, start + since)), behind.width, behind.height, plain.canvas);
    }
    if (matte) {
      const { start, outStart } = placed[part];
      matter ??= new MattePainter(w, h, matte.back);
      return matter.draw(straight.canvas, await unpackMatte(nudgeAt(matte.mattes, start + sample.timestamp - outStart)), matte.width, matte.height);
    }
    if (!key) return straight.canvas;
    if (!keyer) {
      keyer = new KeyPainter(w, h);
      keyer.back = key.back;
    }
    return keyer.draw(straight.canvas, key);
  };
  const picturize = (sample: VideoSample, covered: OffscreenCanvas | null): OffscreenCanvas => {
    const style = styleOf(placed[part]);
    if (portrait && crop!.fit) {
      const { displayWidth: w, displayHeight: h } = sample;
      drawFitted(portrait, covered!, w, h, width, height);
      const canvas = portrait.canvas as OffscreenCanvas;
      return renderer ? renderer.draw(canvas, correction?.(sample.timestamp) ?? NEUTRAL, WHOLE, style) : canvas;
    }
    if (portrait) {
      const { displayWidth: w, displayHeight: h } = sample;
      const window = cropWindow(w, h, crop!.ratio);
      const near = zoomed?.[part] ? ZOOM : 1;
      const [cw, ch] = [(window.width * w) / near, (window.height * h) / near];
      const left = (w - window.width * w) * cropAt(crop!, sample.timestamp, window.width) + (window.width * w - cw) / 2;
      const top = (h - window.height * h) * 0.5 + (window.height * h - ch) * (options.zoom?.y ?? 0.5);
      if (covered) portrait.drawImage(covered, left, top, cw, ch, 0, 0, width, height);
      else sample.draw(portrait, left, top, cw, ch, 0, 0, width, height);
      const canvas = portrait.canvas as OffscreenCanvas;
      return renderer ? renderer.draw(canvas, correction?.(sample.timestamp) ?? NEUTRAL, WHOLE, style) : canvas;
    }
    const frame = covered ?? sample.toVideoFrame();
    try {
      return renderer!.draw(frame, correction?.(sample.timestamp) ?? NEUTRAL, view && zoomed![part] ? view : WHOLE, style);
    } finally {
      if (!covered) (frame as VideoFrame).close();
    }
  };
  /** A címek a kész képre kerülnek, hogy se a közelítés, se a képjavítás ne érje őket. */
  const process = async (sample: VideoSample) => {
    const covered = await cover(sample);
    const picture = renderer || portrait ? picturize(sample, covered) : covered;
    if (!paper) return picture!;
    if (picture) paper.drawImage(picture, 0, 0, width, height);
    else sample.draw(paper, 0, 0, width, height);
    await reel?.draw(paper, sample.timestamp, width, height);
    if (wave) drawWave(paper, wave.look, wave.levels, sample.timestamp, width, height);
    drawTitles(paper, titles, sample.timestamp, width, height);
    if (bar) drawBar(paper, bar, sample.timestamp / duration, width, height);
    if (options.stamp) drawStamp(paper, sample.timestamp, width, height);
    return paper.canvas as OffscreenCanvas;
  };
  const redraw = !!(renderer || portrait || paper || covers.length || ghosts || framed || lifts.size);
  const own = await ownColors();
  const video = new VideoSampleSource({
    codec,
    quality,
    keyFrameInterval: settings.keyFrames ?? 2,
    ...((transform || redraw || own) && {
      transform: {
        ...(transform && !portrait && { width, height, fit: 'contain' as const, force: true }),
        ...(own ? { process: async (sample: VideoSample) => own(redraw ? await process(sample) : sample, sample) } : redraw && { process }),
      },
    }),
  });
  output.addVideoTrack(video);

  const audible = placed.some((s) => !s.muted && media.get(s.sourceId)!.audio);
  const audio = audible || hasExtraSound(options) ? await renderAudio(placed, options) : null;
  if (audio) output.addAudioTrack(audio.source);
  await output.start();

  const follow = audioFollower(audio);
  for (const segment of placed) {
    const track = media.get(segment.sourceId)!.video;
    const sink = new VideoSampleSink(track);
    const warp = options.warp ? warpTime(options.warp, segment.end - segment.start) : null;
    const rate = warp ? await frameRateOf(track) : 0;
    let drawn = 0;
    const place = frameTiming(segment, segment.speed ? await frameRateOf(track) : 0);
    for await (const sample of options.reverse ? backwards(track, segment.start, segment.end) : sink.samples(segment.start, segment.end)) {
      try {
        signal?.throwIfAborted();
        let own = place(sample.timestamp, sample.duration);
        if (!own) continue;
        if (warp) {
          const to = warp.at(own.offset + own.duration);
          // Gyorsítva csak annyi kocka kell, amennyi a felvételben is volt másodpercenként; a kihagyottak idejét a következő veszi át.
          if (to - drawn < 0.9 / rate) continue;
          own = { ...own, offset: drawn, duration: to - drawn };
          drawn = to;
        }
        const timing = options.reverse ? { ...own, offset: Math.max(0, segment.end - segment.start - own.offset - own.duration) } : own;
        for (const { offset, duration: length } of segment.freeze ? repeats(timing) : [timing]) {
          signal?.throwIfAborted();
          const timestamp = segment.outStart + offset;
          sample.setTimestamp(timestamp);
          sample.setDuration(length);
          await follow(timestamp + AUDIO_LEAD);
          await video.add(sample);
          onProgress?.(timestamp, duration);
        }
      } finally {
        sample.close();
      }
    }
  }
  video.close();
  await follow(Infinity);
  await reel?.close();
  await ghosts?.close();
  await parts?.close();
  lifts.forEach((painter) => painter.close());
}
