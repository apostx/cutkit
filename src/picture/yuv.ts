/** A fényerő súlyai színrendszerenként: vörös és kék. */
const WEIGHTS: Record<string, [red: number, blue: number]> = {
  bt709: [0.2126, 0.0722],
  smpte170m: [0.299, 0.114],
  bt470bg: [0.299, 0.114],
  'bt2020-ncl': [0.2627, 0.0593],
};

/** A WebKit a hiányzó színadatot „unspecified” szóval jelzi; a szabvány szerint ilyenkor nem szabadna ott lennie. */
export const knownColors = (colors: VideoColorSpaceInit): VideoColorSpaceInit =>
  Object.fromEntries(Object.entries(colors).filter(([, value]) => value != null && (value as string) !== 'unspecified'));

/**
 * Teljes színleírás. Ha a felvétel fejléce hiányos, a kódolók az egészet a saját alapértelmezésükre cserélnék.
 * Teljesen hiányzó leírásnál a lejátszók szokását követi: HD-nál BT.709, kisebb képnél BT.601.
 */
export function completeColors(given: VideoColorSpaceInit, width: number, height: number): VideoColorSpaceInit {
  const colors = knownColors(given);
  const matrix = colors.matrix ?? (width >= 1280 || height >= 720 ? 'bt709' : 'smpte170m');
  const old = matrix === 'smpte170m' || matrix === 'bt470bg';
  return {
    matrix,
    primaries: colors.primaries ?? (old ? matrix : 'bt709'),
    transfer: colors.transfer ?? (old ? 'smpte170m' : 'bt709'),
    fullRange: colors.fullRange ?? false,
  };
}

/** Ugyanazok a képpontok, más színleírással. Az eredeti kockát lezárja. */
export async function relabel(frame: VideoFrame, colorSpace: VideoColorSpaceInit): Promise<VideoFrame> {
  try {
    const data = new Uint8Array(frame.allocationSize());
    const layout = await frame.copyTo(data);
    const { width, height } = frame.visibleRect!;
    return new VideoFrame(data, {
      format: frame.format!, codedWidth: width, codedHeight: height, layout, colorSpace,
      timestamp: frame.timestamp, duration: frame.duration ?? undefined,
    });
  } finally {
    frame.close();
  }
}

/**
 * RGBA-ból I420, a megadott színleírás szerint. A böngésző ezt magától a saját szabályai szerint végezné;
 * illesztésnél viszont pontosan olyan színekben kell kódolni, amilyet az eredeti felvétel fejléce ígér.
 */
export function toI420(rgba: Uint8ClampedArray, width: number, height: number, colors: VideoColorSpaceInit): Uint8Array<ArrayBuffer> {
  const [kr, kb] = WEIGHTS[colors.matrix ?? 'bt709'] ?? WEIGHTS.bt709;
  const kg = 1 - kr - kb;
  const full = colors.fullRange === true;
  const [offset, luma, chroma] = full ? [0, 1, 1] : [16, 219 / 255, 224 / 255];
  const cw = width >> 1;
  const ch = height >> 1;
  const out = new Uint8Array(width * height + 2 * cw * ch);
  const [yr, yg, yb] = [kr * luma, kg * luma, kb * luma];
  // Négy képpont átlagából egy színérték, ezért a szorzókban a negyed is benne van.
  const u = chroma / (2 * (1 - kb)) / 4;
  const v = chroma / (2 * (1 - kr)) / 4;
  const uAt = width * height;
  const vAt = uAt + cw * ch;
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let k = 0; k < 4; k++) {
        const at = (y + (k >> 1)) * width + x + (k & 1);
        const [pr, pg, pb] = [rgba[at * 4], rgba[at * 4 + 1], rgba[at * 4 + 2]];
        out[at] = offset + yr * pr + yg * pg + yb * pb + 0.5;
        r += pr;
        g += pg;
        b += pb;
      }
      const gray = kr * r + kg * g + kb * b;
      const c = (y >> 1) * cw + (x >> 1);
      out[uAt + c] = Math.min(255, 128 + (b - gray) * u + 0.5);
      out[vAt + c] = Math.min(255, 128 + (r - gray) * v + 0.5);
    }
  }
  return out;
}
