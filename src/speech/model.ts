import { createStore } from '../module/store';
import type { ModelFiles } from './recognizer';

/**
 * NVIDIA Parakeet TDT 0.6b v3 (CC BY 4.0), ONNX-változat: istupakov.
 * Rögzített kiadás és ujjlenyomatok: ha a túloldalon bármi megváltozna, nem futtatjuk.
 */
const SOURCE = 'https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx/resolve/14bad591109f9512ad41f964d38c55b3c5d4a67e/';
const PARTS = {
  features: { name: 'nemo128.onnx', size: 138_778, sha256: '52a876971ab68a567d3654ae5790234601146ca2808381204e00fdc5b99a3c07' },
  vocabulary: { name: 'vocab.txt', size: 93_939, sha256: 'd58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d' },
  decoder: { name: 'decoder_joint-model.int8.onnx', size: 23_543_873, sha256: '4a4a463225c6fb65618ce2d26b4a38e825a372a170b7dcbc1cd23a3e6d6dc5b0' },
  encoder: { name: 'encoder-model.int8.onnx', size: 636_386_400, sha256: '9aae7296cc0207f48dab8f983a8a359ec21cf7bdc224d0e70af1a817681cc441' },
};

const store = createStore({ source: SOURCE, folder: 'beszedfelismero-1', parts: PARTS, name: 'beszédfelismerő' });
export const MODEL_BYTES = store.bytes;
export const hasModel = store.has;
export const removeModel = store.remove;

/** A modell fájljai; ami hiányzik, azt letölti. Munkaszálban kell futnia. */
export async function loadModel(onDownload: (ratio: number) => void, signal: AbortSignal): Promise<ModelFiles> {
  const files = await store.load(onDownload, signal);
  return { ...files, vocabulary: new TextDecoder().decode(files.vocabulary) };
}
