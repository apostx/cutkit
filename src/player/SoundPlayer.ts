import { duckAt } from '../audio/duck';
import { duckOf, type PlacedSound } from '../model/sounds';
import { gainOf, isMuted, locate, speedOf } from '../model/timeline';
import type { Clip, Source } from '../model/types';

interface Content {
  clips: readonly Clip[];
  sources: ReadonlyMap<string, Source>;
  sounds: readonly PlacedSound[];
}

/** Ennél nagyobb elcsúszásnál újra a helyére ugratjuk a hangot. */
const DRIFT = 0.15;

/** A lejátszó hangjai a videókén kívül: narráció, effektek és a külön mikrofonok. */
export class SoundPlayer {
  private content: Content = { clips: [], sources: new Map(), sounds: [] };
  private context: AudioContext | null = null;
  private readonly buffers = new Map<string, AudioBuffer | null>();
  private nodes: AudioBufferSourceNode[] = [];
  /** Az ütemezés kezdete: a hangkártya órája és az idősáv ideje. */
  private base: { clock: number; time: number } | null = null;
  private readonly mic = new Audio();
  private micUrl: string | null = null;
  private playing = false;
  /** A nézés sebessége. */
  rate = 1;

  set(content: Content) {
    this.content = content;
    const used = new Set(content.sounds.map(({ item }) => item.mediaId));
    for (const id of this.buffers.keys()) if (!used.has(id)) this.buffers.delete(id);
    for (const id of used) void this.load(id);
  }

  private async load(id: string) {
    if (this.buffers.has(id)) return;
    this.buffers.set(id, null);
    const source = this.content.sources.get(id);
    if (!source) return void this.buffers.delete(id);
    try {
      const data = await source.file.arrayBuffer();
      this.buffers.set(id, await new OfflineAudioContext(1, 1, 48000).decodeAudioData(data));
      if (this.playing && this.base) this.schedule(this.base.time + (this.context!.currentTime - this.base.clock));
    } catch {
      // Lejátszani nem tudja, de a mentésben ettől még benne lehet.
    }
  }

  /** A videó hangereje: narráció alatt lehalkul. */
  videoVolume(time: number): number {
    return this.content.sounds.length ? duckAt(this.content.sounds.map(({ from, to, item }) => ({ from, to, duck: duckOf(item) })), time) : 1;
  }

  /** Lejátszáskor, még a kattintás közben hívandó, különben az iPhone nem engedi megszólalni. */
  play(time: number) {
    this.playing = true;
    if (this.content.sounds.length) {
      this.context ??= new AudioContext();
      void this.context.resume();
      this.schedule(time);
    }
    this.follow(time);
  }

  pause() {
    this.playing = false;
    this.stop();
    this.mic.pause();
  }

  sync(time: number) {
    if (!this.playing) return;
    // Gyorsított nézésnél csak a beszéd szól; a többi folyton elcsúszna.
    if (this.rate !== 1) this.stop();
    else if (this.context && this.content.sounds.length && (!this.base || Math.abs(this.base.time + this.context.currentTime - this.base.clock - time) > DRIFT)) this.schedule(time);
    this.follow(time);
  }

  private stop() {
    this.nodes.forEach((node) => node.stop());
    this.nodes = [];
    this.base = null;
  }

  private schedule(time: number) {
    this.stop();
    const context = this.context!;
    this.base = { clock: context.currentTime, time };
    for (const { from, to, item } of this.content.sounds) {
      const buffer = this.buffers.get(item.mediaId);
      if (!buffer || to <= time) continue;
      const node = context.createBufferSource();
      node.buffer = buffer;
      const gain = context.createGain();
      gain.gain.value = item.gain;
      node.connect(gain).connect(context.destination);
      const late = Math.max(0, time - from);
      node.start(context.currentTime + Math.max(0, from - time), item.start + late, to - from - late);
      this.nodes.push(node);
    }
  }

  /** A külön mikrofon hangja az épp látszó darabhoz. */
  private follow(time: number) {
    const { clips, sources } = this.content;
    const position = locate(clips, time);
    const clip = position && clips[position.index];
    const dub = clip && !isMuted(clip) ? sources.get(clip.sourceId)?.dub : undefined;
    if (!dub || !position) {
      if (!this.mic.paused) this.mic.pause();
      return;
    }
    if (this.micUrl !== dub.url) {
      this.micUrl = dub.url;
      this.mic.src = dub.url;
    }
    const wanted = position.sourceTime + dub.offset;
    this.mic.playbackRate = speedOf(clip!) * this.rate;
    this.mic.volume = Math.min(1, this.videoVolume(time) * gainOf(clip!));
    if (wanted < 0) return this.mic.pause();
    if (this.mic.readyState > 0 && !this.mic.seeking && Math.abs(this.mic.currentTime - wanted) > DRIFT) this.mic.currentTime = wanted;
    if (this.mic.paused) this.mic.play().catch(() => {});
  }

  destroy() {
    this.pause();
    this.mic.removeAttribute('src');
    void this.context?.close();
  }
}

