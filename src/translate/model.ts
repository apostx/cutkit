import { createStore } from '../module/store';

/** Helsinki-NLP OPUS-MT magyar–angol fordító (Apache 2.0), 8 bites ONNX-változat: Xenova. Rögzített kiadás. */
export const translatorStore = createStore({
  source: 'https://huggingface.co/Xenova/opus-mt-hu-en/resolve/c9e8a7617fb4cb4fca3785c5bb22cfe457cde00b/',
  folder: 'fordito-1',
  name: 'fordító',
  parts: {
    tokens: { name: 'tokenizer.json', size: 6_133_233, sha256: '05467c7d69c3755d66e02b34d58d9643d0b2e7c28d3e761ba6036d7c855326c5' },
    hungarian: { name: 'source.spm', size: 849_914, sha256: 'e53f2bee88be1541f17929195532b2c77e5bbd6dfb69aeb0589d8fe457a2b6b0' },
    encoder: { name: 'encoder_model_quantized.onnx', path: 'onnx/encoder_model_quantized.onnx', size: 51_630_494, sha256: 'f0dce998a12ce35d4880d5f6ac153807be88bb50691244e512e9605b2cabd6fe' },
    decoder: { name: 'decoder_model_merged_quantized.onnx', path: 'onnx/decoder_model_merged_quantized.onnx', size: 58_933_640, sha256: 'c8d9338328feecf6b21ca74a075a8fa6484c45b2fece2b96d2cf65c4cc7c31dd' },
  },
});
