/** Ennyi minta egy AAC-csomag. */
const PACKET = 1024;

/** Egyenletesen telik-e az idő a csomagokon; mikromásodpercben. */
export const isSteady = (times: readonly number[], rate: number) =>
  times.length > 2 && times.every((time, i) => i === 0 || Math.abs(time - times[i - 1] - (PACKET / rate) * 1e6) < 2000);

async function measure(rate: number): Promise<boolean> {
  const config: AudioEncoderConfig = { codec: 'mp4a.40.2', sampleRate: rate, numberOfChannels: 2, bitrate: 128_000 };
  const times: number[] = [];
  const encoder = new AudioEncoder({ output: (chunk) => times.push(chunk.timestamp), error: () => {} });
  encoder.configure(config);
  const block = 8 * PACKET;
  for (let i = 0; i < 2; i++) {
    const data = new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: block, numberOfChannels: 2, timestamp: Math.round((i * block * 1e6) / rate), data: new Float32Array(2 * block) });
    encoder.encode(data);
    data.close();
  }
  await encoder.flush();
  encoder.close();
  // Az első és az utolsó csomag a kódoló ráfutása miatt máshol is eltérhet.
  return isSteady(times.slice(1, -1), rate);
}

/** A beépített kódoló, a csomagok idejét sorszám szerint újraszámolva. A hangot mindig hézag nélkül kapja, így ez pontos. */
const counting = (Native: typeof AudioEncoder) => class extends Native {
  private readonly clock: { rate: number; start: number | null };
  private last: { format: AudioSampleFormat; numberOfChannels: number; end: number } | null = null;

  constructor({ output, error }: AudioEncoderInit) {
    const clock = { rate: 0, start: null as number | null };
    let count = 0;
    super({
      error,
      output: (chunk, meta) => {
        if (clock.start === null) return output(chunk, meta);
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        const at = (n: number) => Math.round(clock.start! + (n * PACKET * 1e6) / clock.rate);
        output(new EncodedAudioChunk({ type: chunk.type, timestamp: at(count), duration: at(count + 1) - at(count), data }), meta);
        count++;
      },
    });
    this.clock = clock;
  }

  configure(config: AudioEncoderConfig) {
    if (config.codec.startsWith('mp4a')) this.clock.rate = config.sampleRate;
    super.configure(config);
  }

  encode(data: AudioData) {
    // A Mediabunny egy csomag csendet ad az elejére, negatív idővel, és abban a WebKit dekódolója összezavarodik. Nulláról
    // indulva a saját késésmérése is pontos; a hang nálunk mindig nullánál kezdődik, tehát máshol ez nem változtat.
    if (this.clock.rate > 0) this.clock.start ??= Math.max(0, data.timestamp);
    this.last = { format: data.format!, numberOfChannels: data.numberOfChannels, end: data.timestamp + data.duration };
    super.encode(data);
  }

  /** A ráfutásnyi hangot a végén magában tartaná, ezért csenddel kell kitolni belőle. */
  async flush() {
    const { last, clock: { rate } } = this;
    this.last = null;
    if (last && rate > 0) {
      const silence = new AudioData({
        format: last.format, sampleRate: rate, numberOfFrames: 2 * PACKET, numberOfChannels: last.numberOfChannels, timestamp: last.end,
        data: new Float32Array(2 * PACKET * last.numberOfChannels),
      });
      super.encode(silence);
      silence.close();
    }
    await super.flush();
  }
};

let checked: Promise<void> | null = null;
/**
 * A WebKit kódolója egy beadott hangdarab minden csomagjának a darab kezdetét adja időnek. Ettől a kész videó hangja
 * késne, másodpercnyi darabokkal pedig szinte végig néma lenne. Ahol a mérés szerint így van, ott mi számoljuk az időt.
 */
export const steadyEncoder = (rate: number) => (checked ??= measure(rate).then(
  (steady) => { if (!steady) globalThis.AudioEncoder = counting(globalThis.AudioEncoder); },
  () => {},
));
