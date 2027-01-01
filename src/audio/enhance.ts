import type { OpenMedia } from '../media/open';
import { boostFor, deepClean } from './deep';
import { loadDeep } from './deepModel';
import { Denoiser, NoiseProfiler } from './denoise';
import { Limiter } from './limiter';
import { Voice } from './voice';
import { Gain, LoudnessMeter, RATE, integratedLoudness, levelingGains } from './loudness';
import { soundDuration, type Pcm, type PlacedSegment, type Stage } from './pcm';
import { renderPcm } from './render';

export interface Enhance {
  /** Egyenletes, a YouTube-hoz illő hangerő. */
  level: boolean;
  /** Állandó háttérzaj csökkentése. */
  denoise: boolean;
  /** Erős zajszűrés: szélre és utcazajra is, neurális hálóval. */
  strong?: boolean;
  /** Teltebb beszédhang: hangszín, sziszegésfogó, enyhe kompresszor. */
  voice?: boolean;
}

export const isEnhancing = (e: Enhance | null | undefined): e is Enhance => !!e && (e.level || e.denoise || !!e.voice);

export interface Enhancer {
  /** A hang előkészítése a lánc előtt; az erős zajszűrés itt van, mert nem tud azonnal felelni. */
  clean(input: AsyncIterable<Pcm>): AsyncIterable<Pcm>;
  /** Új, tiszta állapotú feldolgozó lánc. */
  stages(): Stage[];
  /** A mért hangerő a javítás előtt, LUFS-ban, ha mértük. */
  loudness: number | null;
}

export interface AnalysisOptions {
  /** 0 és 1 között. */
  onProgress?: (ratio: number) => void;
  signal?: AbortSignal;
}

export async function* through(input: AsyncIterable<Pcm>, stages: Stage[]): AsyncGenerator<Pcm, void, void> {
  const pass = (block: Pcm, from: number) => {
    for (let i = from; i < stages.length && block[0].length > 0; i++) block = stages[i].push(block);
    return block;
  };
  for await (const block of input) {
    const out = pass(block, 0);
    if (out[0].length > 0) yield out;
  }
  for (let i = 0; i < stages.length; i++) {
    const out = pass(stages[i].flush(), i + 1);
    if (out[0].length > 0) yield out;
  }
}

/** Végighallgatja a hangot, és ez alapján beállítja a javítást. */
export async function prepareEnhancer(
  sound: PlacedSegment[], media: Map<string, OpenMedia>, enhance: Enhance, { onProgress, signal }: AnalysisOptions = {},
): Promise<Enhancer> {
  const total = soundDuration(sound) * RATE;
  const strong = enhance.denoise && !!enhance.strong;
  const passes = Number(enhance.denoise) + Number(enhance.level) + Number(!!enhance.voice);
  let clean = (input: AsyncIterable<Pcm>): AsyncIterable<Pcm> => input;
  let pass = 0;
  const listen = async (stages: Stage[], use: (block: Pcm, position: number) => void) => {
    let position = 0;
    for await (const block of through(clean(renderPcm(sound, media, RATE)), stages)) {
      signal?.throwIfAborted();
      use(block, position);
      position += block[0].length;
      onProgress?.((pass + Math.min(1, position / total)) / passes);
    }
    pass++;
  };

  // Minden felvételnek saját zaja van, ezért forrásonként külön tanuljuk meg.
  const starts = sound.map((s) => s.outStart * RATE);
  const segmentAt = (frame: number) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (starts[middle] <= frame) low = middle;
      else high = middle - 1;
    }
    return sound[low];
  };
  /** Felvételenként, milyen hangos a beszéd. */
  const loudnesses = async (stages: Stage[]) => {
    const meters = new Map<string, LoudnessMeter>();
    await listen(stages, (block, position) => {
      const { sourceId, muted, fixed } = segmentAt(position);
      if (muted || fixed) return;
      let meter = meters.get(sourceId);
      if (!meter) meters.set(sourceId, meter = new LoudnessMeter());
      meter.add(block);
    });
    return new Map([...meters].map(([id, meter]) => [id, integratedLoudness(meter.energies)]));
  };
  const noise = new Map<string, Float32Array | null>();
  if (strong) {
    // Előbb meg kell tudni, milyen halk a beszéd: a háló csak a szokásos szinten ismeri fel.
    const boosts = new Map([...await loudnesses([])].map(([id, loudness]) => [id, boostFor(loudness)]));
    const model = await loadDeep();
    clean = (input) => deepClean(input, model, (frame) => {
      const { sourceId, fixed } = segmentAt(frame);
      return fixed ? 0 : boosts.get(sourceId) ?? 1;
    });
  } else if (enhance.denoise) {
    const profilers = new Map<string, NoiseProfiler>();
    await listen([], (block, position) => {
      const { sourceId, muted, fixed } = segmentAt(position);
      if (muted || fixed) return;
      let profiler = profilers.get(sourceId);
      if (!profiler) profilers.set(sourceId, profiler = new NoiseProfiler());
      profiler.add(block);
    });
    profilers.forEach((profiler, id) => noise.set(id, profiler.result()));
  }
  const quiet = (): Stage[] =>
    enhance.denoise && !strong ? [new Denoiser((frame) => noise.get(segmentAt(frame).sourceId) ?? null)] : [];
  // A kompresszor a zajt is felhozná, ezért a beszéd szintjét már a megtisztított hangon mérjük.
  const levels = enhance.voice ? await loudnesses(quiet()) : null;
  const levelAt = (frame: number) => {
    const { sourceId, fixed } = segmentAt(frame);
    const loudness = fixed ? undefined : levels?.get(sourceId);
    return loudness !== undefined && Number.isFinite(loudness) ? 10 ** (loudness / 20) : null;
  };
  const cleaning = (): Stage[] => [...quiet(), ...(levels ? [new Voice(levelAt)] : [])];

  let gains: Float32Array | null = null;
  let loudness: number | null = null;
  if (enhance.level) {
    const meter = new LoudnessMeter();
    await listen(cleaning(), (block) => meter.add(block));
    loudness = integratedLoudness(meter.energies);
    gains = levelingGains(meter.energies);
  }

  return {
    loudness, clean,
    stages: () => gains
      // -1,5 dB: a tömörítés után se legyen túlvezérlés. 5 ms előretekintés, kb. 80 ms visszaengedés.
      ? [...cleaning(), new Gain(gains), new Limiter(10 ** (-1.5 / 20), 240, 1 / 3800)]
      : levels ? [...cleaning(), new Limiter(10 ** (-1.5 / 20), 240, 1 / 3800)] : cleaning(),
  };
}
