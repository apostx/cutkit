import { createStore } from '../module/store';

export type VoiceId = 'woman' | 'man';
export const VOICES: [VoiceId, string][] = [['woman', 'Női hang'], ['man', 'Férfi hang']];

/** Kokoro-82M angol felolvasó (hexgrad, Apache 2.0), 8 bites ONNX-változat: onnx-community. Rögzített kiadás. */
export const speakerStore = createStore({
  source: 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/',
  folder: 'felolvaso-1',
  name: 'felolvasó',
  parts: {
    vocabulary: { name: 'tokenizer.json', size: 3_497, sha256: '77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34' },
    woman: { name: 'af_heart.bin', path: 'voices/af_heart.bin', size: 522_240, sha256: 'd583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b' },
    man: { name: 'am_michael.bin', path: 'voices/am_michael.bin', size: 522_240, sha256: '1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1' },
    model: { name: 'model_quantized.onnx', path: 'onnx/model_quantized.onnx', size: 92_361_116, sha256: 'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478' },
  },
});
