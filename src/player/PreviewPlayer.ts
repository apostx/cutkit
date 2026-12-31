import { clipStart, locate, totalDuration } from '../model/timeline';
import type { Clip, Source } from '../model/types';

interface Slot {
  el: HTMLVideoElement;
  sourceId: string | null;
  /** Ide kell még ugrani; amíg egy ugrás tart, csak a legutolsó kérés számít. */
  want: number | null;
}

/**
 * Az idősáv lejátszása két <video> elemmel: az egyik játszik, a másik közben már a következő
 * darab elejére áll, így a vágásnál nincs akadás. A dekódolást a böngésző végzi hardveresen,
 * ezért 4K-nál is gyors.
 */
export class PreviewPlayer {
  onTime: (time: number) => void = () => {};
  onPlaying: (playing: boolean) => void = () => {};
  onSourceError: (sourceId: string) => void = () => {};

  private slots: [Slot, Slot];
  private active = 0;
  private clips: readonly Clip[] = [];
  private sources = new Map<string, Source>();
  private index = 0;
  private time = 0;
  private playing = false;
  /** A következő darabra várunk, mert a másik videó még tölt. */
  private waiting = false;
  private unlocked = false;
  private raf = 0;

  constructor(a: HTMLVideoElement, b: HTMLVideoElement) {
    this.slots = [a, b].map((el) => {
      const slot: Slot = { el, sourceId: null, want: null };
      el.playsInline = true;
      el.preload = 'auto';
      el.addEventListener('loadedmetadata', () => this.flush(slot));
      el.addEventListener('seeked', () => this.flush(slot));
      el.addEventListener('loadeddata', () => this.reveal(slot));
      el.addEventListener('error', () => {
        if (slot.sourceId && el.error) this.onSourceError(slot.sourceId);
      });
      return slot;
    }) as [Slot, Slot];
    document.addEventListener('visibilitychange', this.onHidden);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    document.removeEventListener('visibilitychange', this.onHidden);
    for (const { el } of this.slots) {
      el.pause();
      el.removeAttribute('src');
      el.load();
    }
  }

  private onHidden = () => {
    if (document.hidden) this.pause();
  };

  get isPlaying() {
    return this.playing;
  }

  setTimeline(clips: readonly Clip[], sources: Map<string, Source>, time: number) {
    this.clips = clips;
    this.sources = sources;
    if (clips.length === 0) {
      this.pause();
      return;
    }
    this.seek(time);
  }

  seek(time: number) {
    this.time = Math.min(Math.max(time, 0), totalDuration(this.clips));
    const pos = locate(this.clips, this.time);
    if (!pos) return;
    this.index = pos.index;
    this.waiting = false;
    const clip = this.clips[pos.index];
    this.show(clip.sourceId, Math.min(pos.sourceTime, clip.out - 0.001));
    this.slots[this.active].el.muted = clip.muted;
    this.prepareNext();
    if (this.playing) this.start(this.slots[this.active]);
    this.onTime(this.time);
  }

  /** Egy tetszőleges képkocka mutatása a forrásból, amíg a vágás szélét húzzák. */
  peek(sourceId: string, sourceTime: number) {
    this.pause();
    this.show(sourceId, sourceTime);
  }

  play() {
    if (this.clips.length === 0) return;
    if (this.time >= totalDuration(this.clips) - 0.02) this.seek(0);
    this.playing = true;
    if (!this.unlocked) {
      // Az iOS elemenként kér felhasználói érintést a hangos lejátszáshoz: most mindkettőt feloldjuk.
      const other = this.slots[1 - this.active].el;
      other.play().catch(() => {});
      other.pause();
      this.unlocked = true;
    }
    this.start(this.slots[this.active]);
    this.onPlaying(true);
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.tick);
  }

  pause() {
    if (!this.playing) return;
    this.playing = false;
    this.waiting = false;
    cancelAnimationFrame(this.raf);
    for (const { el } of this.slots) el.pause();
    this.onPlaying(false);
  }

  private start(slot: Slot) {
    slot.el.play().catch((error: DOMException) => {
      if (error.name === 'NotAllowedError') this.pause();
    });
  }

  private tick = () => {
    if (!this.playing) return;
    this.raf = requestAnimationFrame(this.tick);
    const slot = this.slots[this.active];
    const clip = this.clips[this.index];

    if (this.waiting) {
      const next = this.slots[1 - this.active];
      if (next.want !== null || next.el.seeking || next.el.readyState < 2) return;
      this.waiting = false;
      slot.el.pause();
      this.active = 1 - this.active;
      this.enter(this.index + 1);
      return;
    }
    if (slot.want !== null || slot.el.seeking) return;

    const local = slot.el.currentTime;
    if (local < clip.out - 0.008 && !slot.el.ended) {
      this.time = clipStart(this.clips, this.index) + Math.max(0, local - clip.in);
      this.onTime(this.time);
      return;
    }

    const next = this.clips[this.index + 1];
    if (!next) {
      this.time = totalDuration(this.clips);
      this.pause();
      this.onTime(this.time);
    } else if (next.sourceId === clip.sourceId && Math.abs(next.in - clip.out) < 0.001 && !slot.el.ended) {
      this.enter(this.index + 1); // összeérő darabok: a videó megy tovább
    } else {
      this.waiting = true;
    }
  };

  private enter(index: number) {
    this.index = index;
    this.time = clipStart(this.clips, index);
    const slot = this.slots[this.active];
    slot.el.muted = this.clips[index].muted;
    this.reveal(slot);
    if (slot.el.paused) this.start(slot);
    this.prepareNext();
    this.onTime(this.time);
  }

  private prepareNext() {
    const clip = this.clips[this.index];
    const next = this.clips[this.index + 1];
    if (!next || (next.sourceId === clip.sourceId && Math.abs(next.in - clip.out) < 0.001)) return;
    const slot = this.slots[1 - this.active];
    slot.el.pause();
    slot.el.muted = next.muted;
    this.load(slot, next.sourceId, next.in);
  }

  private show(sourceId: string, sourceTime: number) {
    if (this.slots[this.active].sourceId !== sourceId) {
      const other = this.slots[1 - this.active];
      this.slots[this.active].el.pause();
      if (other.sourceId === sourceId || this.slots[this.active].sourceId !== null) this.active = 1 - this.active;
    }
    this.load(this.slots[this.active], sourceId, sourceTime);
  }

  private load(slot: Slot, sourceId: string, time: number) {
    if (slot.sourceId !== sourceId) {
      const source = this.sources.get(sourceId);
      if (!source) return;
      slot.sourceId = sourceId;
      slot.el.src = source.url;
    }
    slot.want = time;
    this.flush(slot);
  }

  private flush(slot: Slot) {
    if (slot.el.seeking || slot.el.readyState < 1) return;
    if (slot.want !== null) {
      const target = slot.want;
      slot.want = null;
      if (Math.abs(slot.el.currentTime - target) > 0.0005) {
        slot.el.currentTime = target;
        return;
      }
    }
    this.reveal(slot);
  }

  /** Csak akkor váltunk képet, amikor az új már kész, így nem villan be fekete. */
  private reveal(slot: Slot) {
    if (slot !== this.slots[this.active] || slot.el.readyState < 2) return;
    this.slots[this.active].el.style.visibility = 'visible';
    this.slots[1 - this.active].el.style.visibility = 'hidden';
  }
}
