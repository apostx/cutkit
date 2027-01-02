import { VideoSample } from 'mediabunny';
import { knownColors, toI420 } from '../picture/yuv';

const HD: VideoColorSpaceInit = { matrix: 'bt709', primaries: 'bt709', transfer: 'bt709', fullRange: false };
/** A mérőszínek: a két szabvány épp a telítetteken tér el a legjobban. */
const SWATCHES = [[40, 160, 60], [200, 40, 40]];
const SIDE = 64;

/** Kódolva és visszajátszva ugyanaz marad-e a vászon színe. */
async function measure(): Promise<boolean> {
  const context = new OffscreenCanvas(SIDE * 2, SIDE).getContext('2d', { willReadFrequently: true })!;
  SWATCHES.forEach((color, i) => {
    context.fillStyle = `rgb(${color})`;
    context.fillRect(i * SIDE, 0, SIDE, SIDE);
  });
  const chunks: EncodedVideoChunk[] = [];
  let config: VideoDecoderConfig | undefined;
  const encoder = new VideoEncoder({ output: (chunk, meta) => { chunks.push(chunk); config ??= meta?.decoderConfig; }, error: () => {} });
  let seen = false;
  const decoder = new VideoDecoder({
    output: (frame) => {
      context.clearRect(0, 0, SIDE * 2, SIDE);
      context.drawImage(frame, 0, 0);
      frame.close();
      seen = true;
    },
    error: () => {},
  });
  try {
    const wanted: VideoEncoderConfig = { codec: 'avc1.42001f', width: SIDE * 2, height: SIDE, bitrate: 2e6, avc: { format: 'avc' } };
    encoder.configure((await VideoEncoder.isConfigSupported(wanted)).supported ? wanted : { codec: 'vp8', width: SIDE * 2, height: SIDE, bitrate: 2e6 });
    const frame = new VideoFrame(context.canvas, { timestamp: 0 });
    encoder.encode(frame, { keyFrame: true });
    frame.close();
    await encoder.flush();
    decoder.configure(config!);
    for (const chunk of chunks) decoder.decode(chunk);
    await decoder.flush();
    return !seen || SWATCHES.every((color, i) => {
      const { data } = context.getImageData(i * SIDE + SIDE / 2, SIDE / 2, 1, 1);
      return color.every((value, c) => Math.abs(value - data[c]) <= 8);
    });
  } catch {
    return true;
  } finally {
    for (const coder of [encoder, decoder]) if (coder.state !== 'closed') coder.close();
  }
}
let honest: Promise<boolean> | null = null;

/** A kódoló fejléce is tartalmazhat ismeretlen színnevet, amit az MP4 írója hibának venne. */
let tidied = false;
function tidyHeads() {
  if (tidied) return;
  tidied = true;
  const Native = globalThis.VideoEncoder;
  globalThis.VideoEncoder = class extends Native {
    constructor({ output, error }: VideoEncoderInit) {
      super({
        error,
        output: (chunk, meta) => {
          const config = meta?.decoderConfig;
          output(chunk, config?.colorSpace && Object.values(config.colorSpace).includes('unspecified') ? { ...meta, decoderConfig: { ...config, colorSpace: knownColors(config.colorSpace) } } : meta);
        },
      });
    }
  };
}

export type FrameMaker = (picture: OffscreenCanvas | VideoSample, timing: { timestamp: number; duration: number }) => VideoSample;

/**
 * A Firefox a vászon képét a régi, SD-s színképlettel kódolja, de HD-snak címkézi: lejátszva minden szín elcsúszik. Nem a
 * böngésző nevét nézzük, hanem megmérjük; ahol így van, ott az átszámítást mi végezzük. Null, ahol nincs rá szükség.
 */
export async function ownColors(): Promise<FrameMaker | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined') return null;
  tidyHeads();
  if (await (honest ??= measure())) return null;
  let paper: OffscreenCanvasRenderingContext2D | null = null;
  return (picture, { timestamp, duration }) => {
    const sample = picture instanceof VideoSample ? picture : null;
    if (sample && !/^(RGB|BGR)/.test(sample.format ?? 'RGB')) return sample; // a dekódolt YUV-kocka változatlanul megy tovább
    const [width, height] = sample ? [sample.displayWidth, sample.displayHeight] : [(picture as OffscreenCanvas).width, (picture as OffscreenCanvas).height];
    if (paper?.canvas.width !== width || paper.canvas.height !== height) paper = new OffscreenCanvas(width, height).getContext('2d', { alpha: false, willReadFrequently: true })!;
    if (sample) sample.draw(paper, 0, 0, width, height);
    else paper.drawImage(picture as OffscreenCanvas, 0, 0);
    return new VideoSample(toI420(paper.getImageData(0, 0, width, height).data, width, height, HD), { format: 'I420', codedWidth: width, codedHeight: height, colorSpace: HD, timestamp, duration });
  };
}

/** Egy vászon kockaként, a kódolónak. */
export const frameOf = (own: FrameMaker | null, canvas: OffscreenCanvas, timing: { timestamp: number; duration: number }) => own?.(canvas, timing) ?? new VideoSample(canvas, timing);
