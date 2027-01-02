import { CanvasSink, EncodedPacketSink, type InputVideoTrack } from 'mediabunny';
import { sourceTimeAt, type PlacedSegment } from '../audio/pcm';
import type { AnalysisOptions } from '../audio/enhance';
import type { OpenMedia } from '../media/open';
import { NEUTRAL, blend, suggest, type Correction } from './correction';
import { fixPixels, hdrFix, hdrOf } from './hdr';

/** Ennyi mintakockánál többet egy felvételből nem nézünk meg. */
const MAX_SAMPLES = 60;
/** A javítás ilyen lassan követi a fények változását, másodpercben: így nem vibrál a kép. */
const SMOOTHING = 6;

/** Az adott felvétel mintavételi rácsa. A forrás idejéhez kötött, így az előnézet és a mentés ugyanazt látja. */
function grid(sound: readonly PlacedSegment[], sourceId: string) {
  const used = sound.filter((s) => s.sourceId === sourceId);
  const total = used.reduce((sum, s) => sum + s.end - s.start, 0);
  const step = Math.max(2, Math.ceil(total / MAX_SAMPLES));
  const times = new Set<number>();
  for (const { start, end } of used) {
    for (let k = Math.floor(start / step); k * step < end; k++) times.add(k * step);
  }
  return { step, times: [...times].sort((a, b) => a - b), smoothing: Math.max(SMOOTHING, step * 1.5) };
}

interface Sample {
  time: number;
  correction: Correction;
}

/** Mintakockák elemzése. Kulcskockákat nézünk, mert azokhoz egyetlen kockát kell dekódolni. */
async function look(track: InputVideoTrack, times: number[], onSample: () => void, signal?: AbortSignal): Promise<Sample[]> {
  const canvases = new CanvasSink(track, { width: 160 });
  const packets = new EncodedPacketSink(track);
  const fix = hdrFix(await hdrOf(track));
  const samples: Sample[] = [];
  const seen = new Set<number>();
  for (const time of times) {
    signal?.throwIfAborted();
    const key = (await packets.getKeyPacket(time, { metadataOnly: true })) ?? (await packets.getFirstKeyPacket({ metadataOnly: true }));
    // Ritka kulcskockáknál a pontos időpontot nézzük, de nagyon messziről nem dekódolunk végig.
    const at = key && (time - key.timestamp < 1.5 || time - key.timestamp > 20) ? key.timestamp : time;
    onSample();
    if (seen.has(at)) continue;
    seen.add(at);
    const canvas = (await canvases.getCanvas(at))?.canvas;
    if (!canvas) continue;
    const context = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
    const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
    fixPixels(data, fix);
    const correction = suggest(data, width, height);
    if (correction) samples.push({ time, correction });
  }
  return samples;
}

function smooth(samples: Sample[], time: number, width: number): Correction {
  const near = samples.map(({ time: t, correction }) => ({ correction, weight: Math.exp(-0.5 * ((t - time) / width) ** 2) }));
  // Ha a közelben nincs értékelhető minta, a legközelebbiek döntenek.
  if (near.some(({ weight }) => weight > 1e-3)) return blend(near);
  return blend([...samples].sort((a, b) => Math.abs(a.time - time) - Math.abs(b.time - time)).slice(0, 2).map(({ correction }) => ({ correction, weight: 1 })));
}

/** A teljes videó elemzése; az eredmény a kész videó idejéhez adja meg a javítást. */
export async function analyzePicture(
  sound: PlacedSegment[], media: Map<string, OpenMedia>, { onProgress, signal }: AnalysisOptions = {},
): Promise<(outTime: number) => Correction> {
  const ids = [...new Set(sound.filter((s) => !s.fixed).map((s) => s.sourceId))];
  const grids = new Map(ids.map((id) => [id, grid(sound, id)]));
  const total = [...grids.values()].reduce((sum, g) => sum + g.times.length, 0);
  let done = 0;
  const samples = new Map<string, Sample[]>();
  for (const [id, { times }] of grids) {
    samples.set(id, await look(media.get(id)!.video, times, () => onProgress?.(++done / total), signal));
  }

  let index = 0;
  let last: { id: string; bucket: number; correction: Correction } | null = null;
  return (outTime) => {
    if (sound[index].outStart > outTime) index = 0;
    while (index < sound.length - 1 && sound[index + 1].outStart <= outTime + 1e-4) index++;
    const { sourceId, fixed } = sound[index];
    if (fixed) return NEUTRAL; // az intró színei szándékosak
    const time = sourceTimeAt(sound[index], outTime);
    // Tizedmásodpercenként elég újraszámolni.
    const bucket = Math.round(time * 10);
    if (last?.id !== sourceId || last.bucket !== bucket) {
      last = { id: sourceId, bucket, correction: smooth(samples.get(sourceId)!, bucket / 10, grids.get(sourceId)!.smoothing) };
    }
    return last.correction;
  };
}

/** Egyetlen kocka javítása az előnézethez, csak a környező minták alapján. */
export async function correctionAt(
  sound: PlacedSegment[], sourceId: string, time: number, track: InputVideoTrack, signal: AbortSignal,
): Promise<Correction> {
  const { times, smoothing } = grid(sound, sourceId);
  const near = times.filter((t) => Math.abs(t - time) < smoothing * 3.5);
  return smooth(await look(track, near.length ? near : [time], () => {}, signal), Math.round(time * 10) / 10, smoothing);
}
