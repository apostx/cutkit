import { createStore } from '../module/store';

/** Magyarról angolra; és angolról németre, mert ehhez van jó, szabadon használható modell. */
export type Pair = 'hu-en' | 'en-de';

/** Helsinki-NLP OPUS-MT magyar–angol fordító (Apache 2.0), 8 bites ONNX-változat: Xenova. Rögzített kiadás. */
const english = createStore({
  source: 'https://huggingface.co/Xenova/opus-mt-hu-en/resolve/c9e8a7617fb4cb4fca3785c5bb22cfe457cde00b/',
  folder: 'fordito-1',
  name: 'fordító',
  parts: {
    tokens: { name: 'tokenizer.json', size: 6_133_233, sha256: '05467c7d69c3755d66e02b34d58d9643d0b2e7c28d3e761ba6036d7c855326c5' },
    source: { name: 'source.spm', size: 849_914, sha256: 'e53f2bee88be1541f17929195532b2c77e5bbd6dfb69aeb0589d8fe457a2b6b0' },
    encoder: { name: 'encoder_model_quantized.onnx', path: 'onnx/encoder_model_quantized.onnx', size: 51_630_494, sha256: 'f0dce998a12ce35d4880d5f6ac153807be88bb50691244e512e9605b2cabd6fe' },
    decoder: { name: 'decoder_model_merged_quantized.onnx', path: 'onnx/decoder_model_merged_quantized.onnx', size: 58_933_640, sha256: 'c8d9338328feecf6b21ca74a075a8fa6484c45b2fece2b96d2cf65c4cc7c31dd' },
  },
});

/** Helsinki-NLP OPUS-MT angol–német fordító (CC BY 4.0), 8 bites ONNX-változat: Xenova. Rögzített kiadás. */
const german = createStore({
  source: 'https://huggingface.co/Xenova/opus-mt-en-de/resolve/1ca130c44c4c5441ef16d48aae521a424ab644f7/',
  folder: 'nemet-fordito-1',
  name: 'német fordító',
  parts: {
    tokens: { name: 'tokenizer.json', size: 5_498_450, sha256: '8e0fcf45621ea87fa680c7f9969c37a7f819c1f4c7658a2e6e0879b866a14b17' },
    source: { name: 'source.spm', size: 768_489, sha256: '678f2a1177d8389f67b66299762dcc4fc567e89b07e212ba91b0c56daecf47ce' },
    encoder: { name: 'encoder_model_quantized.onnx', path: 'onnx/encoder_model_quantized.onnx', size: 49_366_942, sha256: '15834b45fabd2dfb8c6c029b3ca3e7289aeefd90ece798ce42bcf548d1bd3b8d' },
    decoder: { name: 'decoder_model_merged_quantized.onnx', path: 'onnx/decoder_model_merged_quantized.onnx', size: 56_652_404, sha256: '8b46a825964cdd182fe47cc780f0fb87d357eae1f47cf20aa63c1c09be5b510c' },
  },
});

export const translatorStores = { 'hu-en': english, 'en-de': german };
