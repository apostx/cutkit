import {
  AudioSample, AudioSampleSource, EncodedAudioPacketSource, EncodedPacketSink, Quality,
  canEncodeAudio, getFirstEncodableAudioCodec, type AudioSource,
} from 'mediabunny';
import { isEnhancing, prepareEnhancer, through, type AnalysisOptions, type Enhance } from '../audio/enhance';
import { RATE } from '../audio/loudness';
import { planMusic, type MusicVolume, type Song, type Speech } from '../audio/music';
import { loopSong, measureSpeech, mixMusic } from '../audio/song';
import { limited, mixSounds, type SoundJob } from '../audio/mix';
import type { PlacedSegment } from '../audio/pcm';
import { renderPcm } from '../audio/render';
import { openSong, type OpenMedia } from '../media/open';

/** A hang írása darabokban halad, hogy a kép mellett tudjon menni. Mindig azt adja vissza, meddig jutott. */
export type AudioPump = AsyncGenerator<number, void, void>;

/** Háttérzene a mentéshez. */
export interface MusicTrack extends Song {
  file: File;
  volume: MusicVolume;
  /** Amit már tudunk a felvételekről; a hiányzókat mentéskor hallgatjuk végig. */
  speech: Map<string, Speech>;
}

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

/** Dekódolás, közös formátumra hozás (sztereó), csend a néma részekre, igény szerint javítás, majd újrakódolás. */
export async function encodeAudio(
  segments: PlacedSegment[], media: Map<string, OpenMedia>, enhance: Enhance | null = null, analysis: AnalysisOptions = {},
  music: MusicTrack | null = null, sounds: SoundJob[] = [], bitrate = 192_000,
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
  const song = music && await openSong(music.file);
  const plan = music && planMusic(segments, speech, music, music.volume, enhance?.level === true, sounds.filter((s) => s.duck));

  if (!(await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate }))) {
    // Linuxos Chrome-ban és Firefoxban nincs beépített AAC-kódoló, ott a WASM-os változat ugrik be.
    const { registerAacEncoder } = await import('@mediabunny/aac-encoder');
    registerAacEncoder();
  }
  const codec = await getFirstEncodableAudioCodec(['aac', 'opus'], { numberOfChannels: 2, sampleRate });
  if (!codec) throw new Error('Ez a böngésző nem tud hangot kódolni.');
  const source = new AudioSampleSource({ codec, quality: new Quality({ bitrate }) });

  async function* pump(): AudioPump {
    let written = 0; // ennyi minta ment ki eddig
    const raw = renderPcm(segments, media, sampleRate);
    const own = enhancer ? through(enhancer.clean(raw), enhancer.stages()) : raw;
    const voice = sounds.length ? mixSounds(own, sounds, sampleRate) : own;
    const mixed = song && plan ? mixMusic(voice, loopSong(song.audio, sampleRate), plan, sampleRate) : sounds.length || segments.some((s) => (s.gain ?? 1) > 1) ? limited(voice) : voice;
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
