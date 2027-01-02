import { Quality, VideoSampleSink, VideoSampleSource, getFirstEncodableVideoCodec, type InputVideoTrack, type Output } from 'mediabunny';
import { warpTime, type WarpKind } from '../model/warp';
import { agreement, denseFlow, pyramidOf, type Pyramid } from '../picture/flow';
import { toGray } from '../picture/follow';
import { hdrPainter } from '../picture/hdr';
import { Morpher } from '../picture/morph';
import { frameOf, ownColors } from './colors';
import { frameRateOf } from './retime';

/** Lassítás új, köztes kockákkal: állandó sebességgel, vagy fokozatos tempóval. */
export type SmoothJob = { speed: number } | { warp: WarpKind };

/** A mozgást ekkora képen mérjük; a kész kocka ettől még teljes felbontású. */
const SIDE = 448;
/** Ennél kevesebb egyezésnél jelenetváltás van: ott nem szabad összemosni a két képet. */
const CUT = 0.3;
/** Ennyire közel egy valódi kockához azt használjuk. */
const NEAR = 0.04;

interface Frame {
  time: number;
  paper: OffscreenCanvasRenderingContext2D;
  levels: Pyramid | null;
}

/** A kész darab egyes pillanatai a felvétel melyik pillanatát mutatják; mindkettő a darab elejétől. */
export function sourceClock(job: SmoothJob, length: number): { total: number; at: (out: number) => number } {
  if ('speed' in job) return { total: length / job.speed, at: (out) => out * job.speed };
  const warp = warpTime(job.warp, length);
  return {
    total: warp.total,
    at: (out) => {
      let [low, high] = [0, length];
      for (let i = 0; i < 40; i++) {
        const middle = (low + high) / 2;
        if (warp.at(middle) < out) low = middle;
        else high = middle;
      }
      return (low + high) / 2;
    },
  };
}

/** Egyetlen, néma darab sima lassítása. */
export async function exportSmooth(output: Output, track: InputVideoTrack, { start, end }: { start: number; end: number }, job: SmoothJob, bitrate: number, onProgress: (done: number, total: number) => void, signal?: AbortSignal) {
  if (!(await track.canDecode())) throw new Error('Ezt a videóformátumot ez a böngésző nem tudja kicsomagolni.');
  const [width, height] = [Math.round((await track.getDisplayWidth()) / 2) * 2, Math.round((await track.getDisplayHeight()) / 2) * 2];
  const quality = new Quality({ bitrate });
  const codec = await getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width, height, quality });
  if (!codec) throw new Error('Ezt a felbontást ez az eszköz nem tudja kódolni.');
  const video = new VideoSampleSource({ codec, quality, keyFrameInterval: 2 });
  output.addVideoTrack(video);
  await output.start();
  const own = await ownColors();

  const { total, at } = sourceClock(job, end - start);
  const rate = Math.max(24, Math.round(await frameRateOf(track)));
  const scale = Math.min(1, SIDE / Math.max(width, height));
  const [fw, fh] = [width, height].map((n) => Math.max(32, Math.round(n * scale)));
  const small = new OffscreenCanvas(fw, fh).getContext('2d', { willReadFrequently: true })!;
  small.imageSmoothingQuality = 'high';
  const levelsOf = (frame: Frame) => {
    if (!frame.levels) {
      small.drawImage(frame.paper.canvas, 0, 0, fw, fh);
      frame.levels = pyramidOf(toGray(small.getImageData(0, 0, fw, fh).data, fw, fh));
    }
    return frame.levels;
  };
  const blank = (): Frame => ({ time: 0, paper: new OffscreenCanvas(width, height).getContext('2d', { alpha: false })!, levels: null });

  const lift = await hdrPainter(track);
  const samples = new VideoSampleSink(track).samples(start, end);
  const read = async (into: Frame): Promise<Frame | null> => {
    const { value: sample } = await samples.next();
    if (!sample) return null;
    sample.draw(into.paper, 0, 0, width, height);
    lift?.apply(into.paper);
    sample.close();
    return Object.assign(into, { time: Math.max(start, sample.timestamp), levels: null });
  };
  let now = await read(blank());
  if (!now) throw new Error('Ebből a darabból egy kockát sem tudtam kiolvasni.');
  let next = await read(blank());
  /** A mostani képpárhoz kész-e a köztes kockák rajzolója; `cut`, ha a kettő közt jelenetváltás van. */
  let ready: 'no' | 'yes' | 'cut' = 'no';
  let morpher: Morpher | null = null;
  try {
    const count = Math.max(1, Math.round(total * rate));
    for (let n = 0; n < count; n++) {
      signal?.throwIfAborted();
      const wanted = start + at((n / count) * total);
      while (next && next.time <= wanted + 1e-4) {
        const spare: Frame = now;
        now = next;
        next = await read(spare);
        ready = 'no';
      }
      const part = next ? (wanted - now.time) / (next.time - now.time) : 0;
      let picture: OffscreenCanvas = now.paper.canvas;
      if (next && part > NEAR && part < 1 - NEAR) {
        if (ready === 'no') {
          const [a, b] = [levelsOf(now), levelsOf(next)];
          const [there, back] = [denseFlow(a, b), denseFlow(b, a)];
          ready = agreement(there, back, fw, fh) < CUT ? 'cut' : 'yes';
          if (ready === 'yes') (morpher ??= new Morpher(width, height, fw, fh)).load(now.paper.canvas, next.paper.canvas, there, back);
        }
        if (ready === 'yes') picture = morpher!.draw(part);
        else if (part > 0.5) picture = next.paper.canvas;
      } else if (next && part >= 1 - NEAR) picture = next.paper.canvas;
      const sample = frameOf(own, picture, { timestamp: (n / count) * total, duration: total / count });
      await video.add(sample);
      sample.close();
      onProgress((n / count) * total, total);
    }
  } finally {
    await samples.return(undefined);
    morpher?.close();
    lift?.close();
  }
  video.close();
}
