import { neededFolder } from '../project/disk';
import { MemoryFile } from './memory';
import { StreamTarget, type StreamTargetChunk } from 'mediabunny';
import { align } from '../audio/align';
import { findBloopers } from '../audio/bloopers';
import { ClapListener, findHits, findSignals } from '../audio/claps';
import { prepareEnhancer, through } from '../audio/enhance';
import { ClippingMeter } from '../audio/clipping';
import { LoudnessMeter, RATE, integratedLoudness } from '../audio/loudness';
import { findTalkers, trackReader } from '../audio/talkers';
import { measureBeats, measureSong, measureSpeech } from '../audio/song';
import { placeSound, placedLength, silence, sliceSound, soundDuration, type Pcm, type Stage } from '../audio/pcm';
import { renderPcm } from '../audio/render';
import { followBoth } from '../picture/followVideo';
import { measureShake } from '../picture/shake';
import { steadyPlan } from '../picture/steady';
import { inspectPicture } from '../picture/inspect';
import { findScenes } from '../picture/scenes';
import { findBlack } from '../picture/dark';
import { STIR, findStir } from '../picture/stir';
import { findSilences, isNoisy, seemsSpeech, silenceMeter, type Range } from '../audio/silence';
import { VoicePrint } from '../audio/voiceprint';
import { openSong, openSource } from '../media/open';
import type { AlignJob, TalkersJob, StoreJob, Destination, ExportJob, CheckJob, InspectJob, MeasureJob, FollowJob, MotionJob, SceneCut, SceneJob, Stir, StirJob, PreviewJob, SilenceJob, WorkerMessage } from './client';
import { LONG_SILENCE, type Checkup } from '../model/check';
import type { Inspection } from '../model/advice';
import { registerLut } from '../model/looks';
import { runExport } from './run';

const send = (message: WorkerMessage) => self.postMessage(message);
let last = 0;
/** Folyamatjelzés, legfeljebb tízszer másodpercenként. */
const rarely = (message: WorkerMessage) => {
  const now = performance.now();
  if (now - last < 100) return;
  last = now;
  send(message);
};
const abort = new AbortController();

self.onmessage = ({ data }: MessageEvent<ExportJob | PreviewJob | SilenceJob | MeasureJob | AlignJob | TalkersJob | StoreJob | SceneJob | StirJob | FollowJob | MotionJob | CheckJob | InspectJob | 'cancel'>) => {
  if (data === 'cancel') abort.abort();
  else if (data.type === 'preview') void preview(data);
  else if (data.type === 'export') void start(data);
  else if (data.type === 'align') void pair(data);
  else if (data.type === 'talkers') void talkers(data);
  else if (data.type === 'store') void store(data);
  else if (data.type === 'scenes') void scenes(data);
  else if (data.type === 'stirs') void stirs(data);
  else if (data.type === 'follow') void follow(data);
  else if (data.type === 'motion') void motion(data);
  else if (data.type === 'checkup') void checkup(data);
  else if (data.type === 'inspect') void inspect(data);
  else if ('file' in data) void measure(data);
  else void listen(data);
};

interface OpenDestination {
  writable: WritableStream<StreamTargetChunk>;
  /** Csak ez véglegesíti a fájlt. A stream lezárása nem, mert megszakításkor is lezárul. */
  commit(): Promise<Blob | void>;
  discard(): Promise<void>;
}

/** Van böngésző, ahol a tár megnyílik, de az írás egyik vagy másik módja hiányzik, vagy csak a hívásakor derül ki, hogy nem megy. */
async function unlessMissing<T>(open: () => Promise<T>): Promise<T | null> {
  try {
    return await open();
  } catch (error) {
    if (error instanceof TypeError || (error instanceof DOMException && ['NotSupportedError', 'InvalidStateError'].includes(error.name))) return null;
    throw error;
  }
}

function inMemory(): OpenDestination {
  const memory = new MemoryFile();
  return { writable: new WritableStream({ write: (chunk) => memory.write(chunk) }), commit: async () => memory.blob('video/mp4'), discard: async () => {} };
}

/** A kimenet, ahol csak lehet, folyamatosan a lemezre megy, és nem áll össze a memóriában. */
async function openDestination(destination: Destination): Promise<OpenDestination> {
  if (destination.kind === 'file') {
    // A böngésző előbb átmeneti fájlba ír, így elvetéskor a régi fájl érintetlen marad.
    const stream = await destination.handle.createWritable();
    return {
      writable: new WritableStream({ write: (chunk) => stream.write(chunk) }),
      commit: () => stream.close(),
      discard: () => stream.abort().catch(() => {}),
    };
  }
  if (destination.kind === 'memory') return inMemory();
  const root = await neededFolder();
  const handle = await root.getFileHandle(destination.name, { create: true });
  const access = await unlessMissing(() => handle.createSyncAccessHandle());
  if (!access) {
    const stream = await unlessMissing(() => handle.createWritable());
    if (!stream) {
      await root.removeEntry(destination.name).catch(() => {}); // különben egy üres fájl maradna itt
      return inMemory();
    }
    return {
      writable: new WritableStream({ write: (chunk) => stream.write(chunk) }),
      commit: () => stream.close(),
      discard: async () => {
        await stream.abort().catch(() => {});
        await root.removeEntry(destination.name).catch(() => {});
      },
    };
  }
  access.truncate(0);
  return {
    writable: new WritableStream({
      write: ({ data, position }) => {
        access.write(data, { at: position });
      },
    }),
    commit: async () => {
      access.flush();
      access.close();
    },
    discard: async () => {
      access.close();
      await root.removeEntry(destination.name).catch(() => {});
    },
  };
}

const openAll = async (files: ExportJob['files']) =>
  new Map(await Promise.all(files.map(async ({ id, ...source }) => [id, await openSource(source)] as const)));

async function preview({ sound, seconds, files, enhance }: PreviewJob) {
  try {
    const media = await openAll(files);
    const enhancer = await prepareEnhancer(sound, media, enhance);
    const part = sliceSound(sound, 0, seconds);
    const collect = async (blocks: AsyncIterable<Pcm>) => {
      const out = silence(Math.round(seconds * RATE));
      let at = 0;
      for await (const block of blocks) {
        const count = Math.min(block[0].length, out[0].length - at);
        for (let ch = 0; ch < 2; ch++) out[ch].set(block[ch].subarray(0, count), at);
        at += count;
      }
      return out;
    };
    const before = await collect(renderPcm(part, media, RATE));
    const after = await collect(through(enhancer.clean(renderPcm(part, media, RATE)), enhancer.stages()));
    send({ type: 'preview', preview: { before, after } });
  } catch (error) {
    send({ type: 'error', message: explain(error) });
  }
}

async function listen({ type, sound, files }: SilenceJob) {
  try {
    const media = await openAll(files);
    for (const { audio } of media.values()) {
      if (audio && !(await audio.canDecode())) throw new Error('A videó hangját ez a böngésző nem tudja feldolgozni.');
    }
    const total = soundDuration(sound) * RATE;
    let pass = 0;
    const passed = (ratio: number) => rarely({ type: 'analysis', ratio: 1 - 0.5 ** pass * (1 - 0.5 * Math.min(1, ratio)) });
    const measure = async (stages: Stage[], ...others: { add(block: Pcm): void }[]) => {
      const meter = silenceMeter();
      let position = 0;
      for await (const block of through(renderPcm(sound, media, RATE), stages)) {
        meter.add(block);
        others.forEach((o) => o.add(block));
        position += block[0].length;
        passed(position / total);
      }
      pass++;
      return meter.energies;
    };
    const claps = new ClapListener();
    const voice = new VoicePrint();
    let energies = await measure([], ...(type === 'bloopers' ? [claps, voice] : []));
    const noisy = isNoisy(energies);
    if (noisy) {
      const cleaner = await prepareEnhancer(sound, media, { level: false, denoise: true }, { onProgress: passed });
      pass++;
      energies = await measure(cleaner.stages());
    }
    const audible = sound.filter((s) => !s.muted && media.get(s.sourceId)!.audio);
    const isAudible = (t: number) => audible.some((s) => t >= s.outStart && t < s.outStart + placedLength(s));
    const silences = findSilences(energies, isAudible);
    if (type === 'silence') return send({ type, silences, noisy: noisy && seemsSpeech(energies) });
    const signals = findSignals(findHits(claps.highs));
    send({ type, bloopers: findBloopers(signals, silences, soundDuration(sound), (x, y) => voice.distance(x, y)) });
  } catch (error) {
    send({ type: 'error', message: explain(error) });
  }
}

async function measure({ type, file, dub }: MeasureJob) {
  try {
    if (type === 'song') return send({ type, song: await measureSong((await openSong(file)).audio) });
    if (type === 'beats') return send({ type, beats: await measureBeats((await openSong(file)).audio) });
    send({ type, speech: await measureSpeech(await openSource({ file, dub }), (ratio) => rarely({ type: 'analysis', ratio })) });
  } catch (error) {
    send({ type: 'error', message: explain(error) });
  }
}

async function follow({ file, from, to, time, region }: FollowJob) {
  try {
    const { video } = await openSource({ file });
    const points = await followBoth(video, { from, to, time, region }, (ratio) => rarely({ type: 'analysis', ratio }), abort.signal);
    send({ type: 'follow', points });
  } catch (error) {
    send({ type: 'error', message: explain(error) });
  }
}

async function checkup({ segments, files }: CheckJob) {
  try {
    const media = await openAll(files);
    const placed = placeSound(segments);
    const total = soundDuration(placed);
    const black: Range[] = [];
    for (const s of placed) {
      if (s.freeze || !(await media.get(s.sourceId)!.video.canDecode())) continue;
      const found = await findBlack(media.get(s.sourceId)!.video, s.start, s.end, (time) => rarely({ type: 'analysis', ratio: (0.5 * (s.outStart + (time - s.start) / (s.speed ?? 1))) / total }), abort.signal);
      for (const { from, to } of found) {
        const range = { from: s.outStart + (from - s.start) / (s.speed ?? 1), to: s.outStart + (to - s.start) / (s.speed ?? 1) };
        const last = black[black.length - 1];
        if (last && range.from - last.to < 0.05) last.to = range.to;
        else black.push(range);
      }
    }
    const audible = placed.filter((s) => !s.muted && media.get(s.sourceId)!.audio);
    let result: Pick<Checkup, 'silence' | 'distorted' | 'loudness'> = { silence: [], distorted: [], loudness: null };
    if (audible.length > 0) {
      for (const s of audible) if (!(await media.get(s.sourceId)!.audio!.canDecode())) throw new Error('A videó hangját ez a böngésző nem tudja feldolgozni.');
      const [meter, loud, clipping] = [silenceMeter(), new LoudnessMeter(), new ClippingMeter()];
      let position = 0;
      for await (const block of renderPcm(placed, media, RATE)) {
        abort.signal.throwIfAborted();
        for (const m of [meter, loud, clipping]) m.add(block);
        position += block[0].length;
        rarely({ type: 'analysis', ratio: 0.5 + (0.5 * position) / RATE / total });
      }
      const heard = (time: number) => audible.some((s) => time >= s.outStart && time < s.outStart + placedLength(s));
      const loudness = integratedLoudness(loud.energies);
      result = {
        silence: findSilences(meter.energies, heard).filter(({ from, to }) => to - from >= LONG_SILENCE),
        distorted: joinRanges(clipping.bad.map((second) => ({ from: second, to: Math.min(total, second + 1) })), 3),
        loudness: Number.isFinite(loudness) ? loudness : null,
      };
    }
    send({ type: 'checkup', checkup: { black, ...result } });
  } catch (error) {
    send({ type: 'error', message: explain(error) });
  }
}

/** Az egymáshoz közeli részek egybe. */
function joinRanges(ranges: readonly Range[], gap: number): Range[] {
  const out: Range[] = [];
  for (const { from, to } of ranges) {
    const last = out[out.length - 1];
    if (last && from - last.to <= gap) last.to = to;
    else out.push({ from, to });
  }
  return out;
}

async function inspect({ file: { id, ...file }, picture, sound }: InspectJob) {
  try {
    const source = await openSource(file);
    let done = 0;
    const step = () => send({ type: 'analysis', ratio: ++done / (picture.length + 1) });
    const look = await source.video.canDecode() ? await inspectPicture(source.video, picture, step, abort.signal) : null;
    let heard: Inspection['sound'] = null;
    if (sound.length > 0 && source.audio && await source.audio.canDecode()) {
      const [meter, loud] = [silenceMeter(), new LoudnessMeter()];
      const placed = placeSound(sound.map(({ from, to }) => ({ sourceId: id, in: from, out: to, muted: false })));
      for await (const block of renderPcm(placed, new Map([[id, source]]), RATE)) {
        abort.signal.throwIfAborted();
        for (const m of [meter, loud]) m.add(block);
      }
      heard = { loudness: integratedLoudness(loud.energies), noisy: isNoisy(meter.energies), speech: seemsSpeech(meter.energies) };
    }
    send({ type: 'inspection', inspection: { picture: look, sound: heard } });
  } catch (error) {
    send({ type: 'error', message: explain(error) });
  }
}

async function motion({ file, from, to, strength }: MotionJob) {
  try {
    const { video } = await openSource({ file });
    const ratio = (await video.getDisplayWidth()) / (await video.getDisplayHeight());
    const moves = await measureShake(video, from, to, (time) => rarely({ type: 'analysis', ratio: (time - from) / (to - from) }), abort.signal);
    send({ type: 'motion', plan: steadyPlan(moves, strength, ratio) });
  } catch (error) {
    send({ type: 'error', message: explain(error) });
  }
}

async function scenes({ segments, files }: SceneJob) {
  try {
    const media = await openAll(files);
    const total = segments.reduce((sum, s) => sum + s.out - s.in, 0);
    let before = 0;
    const cuts: SceneCut[] = [];
    for (const { sourceId, in: from, out: to } of segments) {
      const found = await findScenes(media.get(sourceId)!.video, from, to, (time) => rarely({ type: 'analysis', ratio: (before + time - from) / total }), abort.signal);
      cuts.push(...found.map((time) => ({ sourceId, time })));
      before += to - from;
    }
    send({ type: 'scenes', cuts });
  } catch (error) {
    send({ type: 'error', message: explain(error) });
  }
}

async function stirs({ segments, files }: StirJob) {
  try {
    const media = await openAll(files);
    const total = segments.reduce((sum, s) => sum + s.out - s.in, 0);
    let before = 0;
    const found: Stir[] = [];
    for (const { sourceId, in: from, out: to } of segments) {
      const { video } = media.get(sourceId)!;
      if (await video.canDecode()) {
        const changes = await findStir(video, from, to, (time) => rarely({ type: 'analysis', ratio: (before + time - from) / total }), abort.signal);
        found.push(...changes.filter(({ change }) => change >= STIR).map(({ time }) => ({ sourceId, time })));
      }
      before += to - from;
    }
    send({ type: 'stirs', stirs: found });
  } catch (error) {
    send({ type: 'error', message: explain(error) });
  }
}

async function store({ name, file }: StoreJob) {
  let destination: OpenDestination | null = null;
  try {
    destination = await openDestination({ kind: 'storage', name });
    const writer = destination.writable.getWriter();
    const CHUNK = 8 * 1024 * 1024;
    for (let position = 0; position < file.size; position += CHUNK) await writer.write({ type: 'write', data: new Uint8Array(await file.slice(position, position + CHUNK).arrayBuffer()), position });
    await destination.commit();
    send({ type: 'done' });
  } catch (error) {
    await destination?.discard();
    send({ type: 'error', message: explain(error) });
  }
}

async function talkers({ first, second, offset }: TalkersJob) {
  try {
    const [own, other] = [(await openSong(first)).audio, (await openSong(second)).audio];
    for (const audio of [own, other]) if (!(await audio.canDecode())) throw new Error('Ezt a hangot ez a böngésző nem tudja feldolgozni.');
    // Csak ott lehet dönteni, ahol mindkét kamera felvett.
    const from = Math.max(0, -offset);
    const length = Math.min(await own.computeDuration(), (await other.computeDuration()) - offset) - from;
    const found = length > 0 ? await findTalkers(trackReader(own, from, length), trackReader(other, from + offset, length), length, (ratio) => rarely({ type: 'analysis', ratio }), abort.signal) : null;
    send({ type: 'talkers', talkers: found && found.map((turn) => ({ ...turn, time: turn.time + from })) });
  } catch (error) {
    send({ type: 'error', message: explain(error) });
  }
}

async function pair({ video, external }: AlignJob) {
  try {
    const own = (await openSong(video)).audio;
    const other = (await openSong(external)).audio;
    for (const audio of [own, other]) if (!(await audio.canDecode())) throw new Error('Ezt a hangot ez a böngésző nem tudja feldolgozni.');
    send({ type: 'align', alignment: await align(own, other, (ratio) => rarely({ type: 'analysis', ratio }), abort.signal) });
  } catch (error) {
    send({ type: 'error', message: explain(error) });
  }
}

async function start(job: ExportJob) {
  let destination: OpenDestination | null = null;
  try {
    if (job.lut) registerLut(job.lut);
    const media = await openAll(job.files);
    destination = await openDestination(job.destination);
    await runExport({
      segments: job.segments,
      media,
      target: new StreamTarget(destination.writable, { chunked: true }),
      precise: job.precise,
      smart: job.smart,
      reverse: job.reverse,
      soundOnly: job.soundOnly,
      focuses: job.focuses,
      wave: job.wave,
      blurEdges: job.blurEdges,
      bar: job.bar,
      stamp: job.stamp,
      warp: job.warp,
      smooth: job.smooth,
      steady: job.steady,
      key: job.key,
      matte: job.matte,
      behind: job.behind,
      grain: job.grain,
      split: job.split,
      grades: job.grades,
      signal: abort.signal,
      enhance: job.enhance,
      picture: job.picture,
      zoom: job.zoom,
      look: job.look,
      music: job.music,
      titles: job.titles,
      inserts: job.inserts,
      covers: job.covers,
      ghosts: job.ghosts,
      sounds: job.sounds,
      speech: job.speech,
      onProgress: (done, total) => rarely({ type: 'progress', done, total }),
      onAnalysis: (step, ratio) => rarely({ type: 'analysis', step, ratio }),
    });
    const file = await destination.commit();
    send({ type: 'done', ...(file && { file }) });
  } catch (error) {
    await destination?.discard();
    send({ type: 'error', message: explain(error), final: error instanceof DOMException && ['QuotaExceededError', 'NotReadableError', 'NotFoundError'].includes(error.name) });
  }
}

function explain(error: unknown): string {
  if (error instanceof DOMException && error.name === 'QuotaExceededError') {
    return 'Elfogyott a hely. Ha ez privát ablak, nyisd meg az oldalt rendes ablakban, mert itt hamar betelik. Ha nem az, szabadíts fel tárhelyet az eszközön, vagy ments kisebb felbontásban.';
  }
  if (error instanceof DOMException && error.name === 'NotReadableError') {
    return 'Az eredeti videó már nem olvasható. Lehet, hogy átnevezted vagy áthelyezted; hozd be újra.';
  }
  return error instanceof Error ? error.message : String(error);
}
