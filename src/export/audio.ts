import {
  AudioSample, AudioSampleSource, EncodedAudioPacketSource, EncodedPacketSink, Quality,
  canEncodeAudio, getFirstEncodableAudioCodec, type AudioSource,
} from 'mediabunny';
import { steadyEncoder } from './sound';
import { isEnhancing, prepareEnhancer, through, type AnalysisOptions, type Enhance } from '../audio/enhance';
import { RATE } from '../audio/loudness';
import { planMusic, type MusicVolume, type Song, type SongWindow, type Speech } from '../audio/music';
import { arrangeSong, loopSong, measureSpeech, mixMusic } from '../audio/song';
import { limited, mixSounds, type SoundJob } from '../audio/mix';
import type { Pcm, PlacedSegment } from '../audio/pcm';
import type { Range } from '../audio/silence';
import { renderPcm } from '../audio/render';
import { openSong, type OpenMedia } from '../media/open';

/** A hang írása darabokban halad, hogy a kép mellett tudjon menni. Mindig azt adja vissza, meddig jutott. */
export type AudioPump = AsyncGenerator<number, void, void>;

/** Háttérzene a mentéshez: melyik szám mettől meddig szól. */
export interface MusicTrack {
  songs: (Song & SongWindow & { file: File; volume: MusicVolume })[];
  /** Amit már tudunk a felvételekről; a hiányzókat mentéskor hallgatjuk végig. */
  speech: Map<string, Speech>;
}

export interface AudioOutput {
  source: AudioSource;
  pump: AudioPump;
}

/** Linuxos Chrome-ban és Firefoxban nincs beépített AAC-kódoló, ott a WASM-os változat ugrik be. */
export async function prepareAac(sampleRate: number) {
  if (await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate })) return steadyEncoder(sampleRate);
  const { registerAacEncoder } = await import('@mediabunny/aac-encoder');
  registerAacEncoder();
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

/** Dekódolás, közös formátumra hozás (sztereó), csend a néma részekre, igény szerint javítás, majd újrakódolás. */
export async function encodeAudio(
  segments: PlacedSegment[], media: Map<string, OpenMedia>, enhance: Enhance | null = null, analysis: AnalysisOptions = {},
  music: MusicTrack | null = null, sounds: SoundJob[] = [], bitrate = 192_000, spoken: readonly Range[] = [],
): Promise<AudioOutput> {
  const rates = new Set<number>();
  for (const s of segments) {
    const audio = media.get(s.sourceId)!.audio;
    if (!s.muted && audio) {
      if (!(await audio.canDecode())) throw new Error('A videó hangját ez a böngésző nem tudja feldolgozni. Némítsd el, vagy próbáld másik böngészővel.');
      rates.add(await audio.getSampleRate());
    }
  }
  const only = [...rates][0];
  const sampleRate = !music && sounds.length === 0 && !isEnhancing(enhance) && rates.size === 1 && only === 44100 ? only : RATE;
  const enhancer = isEnhancing(enhance) ? await prepareEnhancer(segments, media, enhance, analysis) : null;

  const speech = new Map(music?.speech);
  if (music) {
    const unknown = [...new Set(segments.filter((s) => !s.muted && !s.fixed).map((s) => s.sourceId))].filter((id) => !speech.has(id));
    for (const [i, id] of unknown.entries()) {
      speech.set(id, await measureSpeech(media.get(id)!, (ratio) => analysis.onProgress?.((i + ratio) / unknown.length), analysis.signal));
    }
  }
  const songs = await Promise.all((music?.songs ?? []).map(async (song) => ({
    audio: (await openSong(song.file)).audio,
    plan: planMusic(segments, speech, song, song.volume, enhance?.level === true, [...sounds.filter((s) => s.duck === true), ...spoken], song),
  })));

  await prepareAac(sampleRate);
  const codec = await getFirstEncodableAudioCodec(['aac', 'opus'], { numberOfChannels: 2, sampleRate });
  if (!codec) throw new Error('Ez a böngésző nem tud hangot kódolni.');
  const source = new AudioSampleSource({ codec, quality: new Quality({ bitrate }) });

  async function* pump(): AudioPump {
    let written = 0; // ennyi minta ment ki eddig
    const raw = renderPcm(segments, media, sampleRate);
    const own = enhancer ? through(enhancer.clean(raw), enhancer.stages()) : raw;
    const voice = sounds.length ? mixSounds(own, sounds, sampleRate) : own;
    const mixed = songs.length > 0 ? songs.reduce((under, { audio, plan }) => mixMusic(under, plan.layout ? arrangeSong(audio, plan.layout, sampleRate) : loopSong(audio, sampleRate), plan, sampleRate), voice as AsyncIterable<Pcm>) : sounds.length || segments.some((s) => (s.gain ?? 1) > 1) ? limited(voice) : voice;
    for await (const [left, right] of mixed) {
      const data = new Float32Array(left.length * 2);
      data.set(left);
      data.set(right, left.length);
      const sample = new AudioSample({
        data, format: 'f32-planar', numberOfChannels: 2, sampleRate, timestamp: written / sampleRate,
      });
      written += left.length;
      await source.add(sample);
      sample.close();
      yield written / sampleRate;
    }
  }
  return { source, pump: pump() };
}
