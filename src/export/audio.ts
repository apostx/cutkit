import {
  AudioSample, AudioSampleSink, AudioSampleSource, EncodedAudioPacketSource, EncodedPacketSink, Quality,
  canEncodeAudio, getFirstEncodableAudioCodec, type AudioSource,
} from 'mediabunny';
import type { OpenMedia } from '../media/open';

/** Egy szakasz a kész videó idejében: a forrás [start, end) része az outStart ponttól szól. */
export interface PlacedSegment {
  sourceId: string;
  start: number;
  end: number;
  outStart: number;
  muted: boolean;
}

/** A hang írása darabokban halad, hogy a kép mellett tudjon menni. Mindig azt adja vissza, meddig jutott. */
export type AudioPump = AsyncGenerator<number, void, void>;

export interface AudioOutput {
  source: AudioSource;
  pump: AudioPump;
}

/** A hang változatlan átmásolása. */
export async function copyAudio(segments: PlacedSegment[], media: Map<string, OpenMedia>): Promise<AudioOutput> {
  const firstTrack = media.get(segments[0].sourceId)!.audio!;
  const source = new EncodedAudioPacketSource((await firstTrack.getCodec())!);
  const decoderConfig = (await firstTrack.getDecoderConfig())!;

  async function* pump(): AudioPump {
    let meta: EncodedAudioChunkMetadata | undefined = { decoderConfig };
    let written = 0;
    for (const segment of segments) {
      const sink = new EncodedPacketSink(media.get(segment.sourceId)!.audio!);
      const first = (await sink.getPacket(segment.start)) ?? (await sink.getFirstPacket());
      if (!first) continue;
      for await (const packet of sink.packets(first)) {
        // Az a csomag tartozik ide, amelyiknek a közepe a szakaszba esik.
        const middle = packet.timestamp + packet.duration / 2;
        if (middle < segment.start) continue;
        if (middle >= segment.end) break;
        const timestamp = Math.max(segment.outStart + packet.timestamp - segment.start, written);
        await source.add(packet.clone({ timestamp }), meta);
        meta = undefined;
        written = timestamp + packet.duration;
        yield written;
      }
    }
  }
  return { source, pump: pump() };
}

/** Dekódolás, közös formátumra hozás (sztereó), csend a néma részekre, majd újrakódolás. */
export async function encodeAudio(segments: PlacedSegment[], media: Map<string, OpenMedia>): Promise<AudioOutput> {
  const rates = new Set<number>();
  for (const s of segments) {
    const audio = media.get(s.sourceId)!.audio;
    if (!s.muted && audio) {
      if (!(await audio.canDecode())) throw new Error('A videó hangját ez a böngésző nem tudja feldolgozni. Némítsd el, vagy próbáld másik böngészővel.');
      rates.add(await audio.getSampleRate());
    }
  }
  const only = [...rates][0];
  const sampleRate = rates.size === 1 && (only === 44100 || only === 48000) ? only : 48000;

  if (!(await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate }))) {
    // Linuxos Chrome-ban és Firefoxban nincs beépített AAC-kódoló, ott a WASM-os változat ugrik be.
    const { registerAacEncoder } = await import('@mediabunny/aac-encoder');
    registerAacEncoder();
  }
  const codec = await getFirstEncodableAudioCodec(['aac', 'opus'], { numberOfChannels: 2, sampleRate });
  if (!codec) throw new Error('Ez a böngésző nem tud hangot kódolni.');
  const source = new AudioSampleSource({ codec, quality: new Quality({ bitrate: 192_000 }) });

  async function* pump(): AudioPump {
    let written = 0; // képkockányi pontosság helyett mintányi: ennyi minta ment ki eddig

    const emit = async (data: Float32Array<ArrayBuffer>) => {
      const frames = data.length / 2;
      if (frames === 0) return;
      const sample = new AudioSample({
        data, format: 'f32-planar', numberOfChannels: 2, sampleRate, timestamp: written / sampleRate,
      });
      written += frames;
      await source.add(sample);
      sample.close();
    };

    for (const segment of segments) {
      const target = Math.round((segment.outStart + segment.end - segment.start) * sampleRate);
      const audio = media.get(segment.sourceId)!.audio;

      if (!segment.muted && audio) {
        const base = Math.round(segment.outStart * sampleRate);
        const channels = await audio.getNumberOfChannels();
        let carry: number[] | null = null; // az előző blokk utolsó mintái, az átmenethez
        for await (const sample of new AudioSampleSink(audio).samples(segment.start, segment.end)) {
          const { numberOfFrames: n, sampleRate: rate } = sample;
          const planes = Array.from({ length: channels }, (_, planeIndex) => {
            const plane = new Float32Array(n);
            sample.copyTo(plane, { planeIndex, format: 'f32-planar' });
            return plane;
          });
          const t0 = sample.timestamp - segment.start;
          sample.close();

          // Mely kimeneti minták esnek ebbe a blokkba?
          const from = Math.max(written, base + Math.ceil(t0 * sampleRate - 1e-3));
          const to = Math.min(target, base + Math.ceil((t0 + n / rate) * sampleRate - 1e-3));
          while (written < from) {
            await emit(new Float32Array(2 * Math.min(from - written, sampleRate)));
          }
          const count = to - from;
          if (count > 0) {
            const out = new Float32Array(count * 2);
            for (let ch = 0; ch < 2; ch++) {
              const plane = planes[Math.min(ch, channels - 1)];
              const before = carry?.[Math.min(ch, channels - 1)] ?? plane[0];
              for (let i = 0; i < count; i++) {
                const x = ((from + i - base) / sampleRate - t0) * rate;
                const k = Math.floor(x + 1e-6);
                const f = Math.max(0, x - k);
                const a = k < 0 ? before : plane[Math.min(k, n - 1)];
                const b = plane[Math.min(Math.max(k + 1, 0), n - 1)];
                out[ch * count + i] = a + (b - a) * f;
              }
            }
            await emit(out);
          }
          carry = planes.map((p) => p[n - 1]);
          yield written / sampleRate;
        }
      }

      while (written < target) {
        await emit(new Float32Array(2 * Math.min(target - written, sampleRate)));
        yield written / sampleRate;
      }
    }
  }
  return { source, pump: pump() };
}
