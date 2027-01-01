import * as ort from 'onnxruntime-web/wasm';
import landscape from './models/matte-landscape.onnx?url';
import portrait from './models/matte-portrait.onnx?url';
import weights from './models/matte-weights.onnx?url';
import { matteSize } from './size';


const bytes = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error('A háttér-felismerő nem töltődött le. Ellenőrizd a netet, és próbáld újra.');
  return new Uint8Array(await response.arrayBuffer());
};

/** Longpipe „medium” (MIT): beszélő embert vág ki a háttérből. */
export class Matter {
  private constructor(private readonly session: ort.InferenceSession, readonly width: number, readonly height: number) {}

  static async load(wide: boolean): Promise<Matter> {
    ort.env.wasm.numThreads = 1;
    const [graph, own] = await Promise.all([bytes(wide ? landscape : portrait), bytes(weights)]);
    // A váz és a közös súlyok: két egymás után fűzött protobuf-üzenet egynek számít.
    const model = new Uint8Array(graph.length + own.length);
    model.set(graph);
    model.set(own, graph.length);
    const { width, height } = matteSize(wide ? 2 : 1, wide ? 1 : 2);
    return new Matter(await ort.InferenceSession.create(model, { executionProviders: ['wasm'] }), width, height);
  }

  /** Mennyire ember az egyes képpontokon, 0–255. */
  async find(rgba: Uint8ClampedArray): Promise<Uint8Array> {
    const { width, height } = this;
    const count = width * height;
    const input = new Float32Array(3 * count);
    for (let i = 0; i < count; i++) {
      input[i] = rgba[4 * i] / 255;
      input[count + i] = rgba[4 * i + 1] / 255;
      input[2 * count + i] = rgba[4 * i + 2] / 255;
    }
    const { alpha } = await this.session.run({ rgb: new ort.Tensor('float32', input, [1, 3, height, width]) });
    return Uint8Array.from(alpha.data as Float32Array, (a) => Math.round(Math.min(1, Math.max(0, a)) * 255));
  }
}
