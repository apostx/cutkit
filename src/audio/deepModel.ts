import { BANDS, DEEP, type DeepModel } from './deep';
import url from './models/deepfilter.onnx?url';

let loading: Promise<DeepModel> | null = null;

/** A háló és a futtatója csak akkor töltődik le, amikor tényleg kell. */
export const loadDeep = (): Promise<DeepModel> => (loading ??= (async (): Promise<DeepModel> => {
  const [ort, response] = await Promise.all([import('onnxruntime-web/wasm'), fetch(url)]);
  if (!response.ok) throw new Error('A zajszűrő nem töltődött le. Ellenőrizd a netet, és próbáld újra.');
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(new Uint8Array(await response.arrayBuffer()), { executionProviders: ['wasm'] });
  return async (bands, spectrum, frames) => {
    const { erb_mask: mask, df_coefs: filter } = await session.run({
      feat_erb: new ort.Tensor('float32', bands, [1, 1, frames, BANDS]), feat_spec: new ort.Tensor('float32', spectrum, [1, 2, frames, DEEP]),
    });
    return { mask: mask.data as Float32Array, filter: filter.data as Float32Array };
  };
})().catch((error) => {
  loading = null;
  throw error;
}));
