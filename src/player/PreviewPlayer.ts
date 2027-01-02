import { isPhone } from '../device';
import { clipStart, gainOf, isMuted, locate, speedOf, totalDuration } from '../model/timeline';
import type { Clip, Source } from '../model/types';
import { WHOLE_VIEW, combine, isWhole, viewMatrix, type View } from '../model/view';
import { ghostMotion, isMoving, type Ghost } from '../model/dissolves';
import { focusView, type PlacedMove } from '../model/focus';
import { PLAIN_TINT, type Tint } from '../model/grade';
import { NO_ZOOM, ZOOM, zoomPlan, type Zoom } from '../model/zoom';

interface Slot {
  el: HTMLVideoElement;
  sourceId: string | null;
  url: string | null;
  /** Ide kell még ugrani; amíg egy ugrás tart, csak a legutolsó kérés számít. */
  want: number | null;
  zoomed: boolean;
  gain: number;
  view: View | undefined;
  /** Ennek a darabnak nem szól a hangja. */
  quiet: boolean;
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
  /** Kimerevített képnél a videó áll, az időt az óra méri. */
  private still: { clock: number; time: number } | null = null;
  /** A narráció miatti halkítás; a darab saját hangereje ezzel szorzódik. */
  private level = 1;
  /** Az eredetinél hangosabbhoz erősítő kell, a videóelem legfeljebb az eredetit tudja. */
  private amp: { context: AudioContext; gains: GainNode[] } | null = null;
  /** Hang nélküli lejátszás, például narráció felvételekor. */
  silent = false;
  /** A nézés sebessége, a darabok saját sebességén felül. */
  private pace = 1;
  private zoom: Zoom = NO_ZOOM;
  /** Színstílus; az intrót és az outrót nem érinti. */
  private look: string | null = null;
  /** Ezekhez a felvételekhez saját, összeszínezett szűrő van. */
  private graded: Tint['grades'] = {};
  private plan: boolean[] = [];
  private near: readonly PlacedMove[] = [];
  private moving: readonly Ghost[] = [];
  private readonly resize = new ResizeObserver(() => this.slots.forEach((slot) => this.frame(slot)));

  constructor(a: HTMLVideoElement, b: HTMLVideoElement) {
    this.slots = [a, b].map((el) => {
      const slot: Slot = { el, sourceId: null, url: null, want: null, zoomed: false, gain: 1, view: undefined, quiet: true };
      el.playsInline = true;
      el.preload = 'auto';
      el.addEventListener('loadedmetadata', () => {
        this.frame(slot);
        this.flush(slot);
      });
      this.resize.observe(el);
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
    this.resize.disconnect();
    document.removeEventListener('visibilitychange', this.onHidden);
    void this.amp?.context.close();
    for (const { el } of this.slots) {
      el.pause();
      el.removeAttribute('src');
      el.load();
    }
  }

  /** Elengedi a videókat, hogy egy másik lejátszónak is jusson dekódoló; a setTimeline újra betölti őket. */
  suspend() {
    this.pause();
    for (const slot of this.slots) {
      slot.sourceId = null;
      slot.want = null;
      slot.el.removeAttribute('src');
      slot.el.load();
    }
  }

  private onHidden = () => {
    if (document.hidden) this.pause();
  };

  /** Narráció alatt a videó hangja lehalkul. (Az iPhone ezt nem engedi, ott csak a kész videóban halkul.) */
  set volume(value: number) {
    this.level = value;
    this.slots.forEach((slot, i) => this.loudness(slot, i));
  }

  private loudness(slot: Slot, i: number) {
    const wanted = this.level * slot.gain;
    // Az iPhone a hangerőt nem engedi állítani, a némítást igen.
    const hush = slot.quiet || this.level === 0;
    if (slot.el.muted !== hush) slot.el.muted = hush;
    const own = Math.min(1, wanted);
    if (Math.abs(slot.el.volume - own) > 0.01) slot.el.volume = own;
    if (this.amp) this.amp.gains[i].gain.value = Math.max(1, wanted);
  }

  /** Csak akkor kapcsoljuk be az erősítőt, ha tényleg kell: onnantól a videó hangja végleg azon megy át. */
  private amplify() {
    if (!this.amp && !isPhone() && this.clips.some((c) => gainOf(c) > 1)) {
      try {
        const context = new AudioContext();
        this.amp = { context, gains: this.slots.map(({ el }) => {
          const gain = context.createGain();
          context.createMediaElementSource(el).connect(gain).connect(context.destination);
          return gain;
        }) };
        this.slots.forEach((slot, i) => this.loudness(slot, i));
      } catch {
        // Erősítő nélkül az eredeti hangerővel szól; a kész videóban hangosabb lesz.
      }
    }
    void this.amp?.context.resume();
  }

  set rate(value: number) {
    this.pace = value;
    this.slots.forEach((slot, i) => { if (slot.sourceId) this.dress(slot, i === this.active ? this.index : Math.min(this.index + 1, this.clips.length - 1)); });
    if (this.still) this.still = { clock: performance.now(), time: this.time };
  }

  /** Ráközelítések egy-egy részletre; lejátszás közben kockánként mozdul. */
  set focuses(placed: readonly PlacedMove[]) {
    this.near = placed;
    this.frame(this.slots[this.active]);
  }

  /** Átmenetek, amelyek közben a videó képe is elmozdul. */
  set ghosts(placed: readonly Ghost[]) {
    this.moving = placed.filter(isMoving);
    this.frame(this.slots[this.active]);
  }

  /** Szól, hol tart; előtte a mozgó ráközelítést is a helyére teszi. */
  private report() {
    if (this.near.length > 0 || this.moving.length > 0) this.frame(this.slots[this.active]);
    this.onTime(this.time);
  }

  /** Az épp látszó videó; a fölé kerülő rétegek ehhez igazodnak. */
  get visible(): HTMLVideoElement {
    return this.slots[this.active].el;
  }

  get isPlaying() {
    return this.playing;
  }

  setTimeline(clips: readonly Clip[], sources: Map<string, Source>, time: number, zoom: Zoom, { look, grades }: Tint = PLAIN_TINT) {
    this.clips = clips;
    this.look = look;
    this.graded = grades;
    this.zoom = zoom;
    this.plan = zoom.on ? zoomPlan(clips) : [];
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
    this.dress(this.slots[this.active], pos.index);
    this.prepareNext();
    if (this.playing) this.start(this.slots[this.active]);
    this.report();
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
    this.amplify();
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
    if (this.clips[this.index]?.freeze) {
      slot.el.pause();
      this.still = { clock: performance.now(), time: this.time };
      return;
    }
    this.still = null;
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
    if (this.still) {
      const time = this.still.time + ((performance.now() - this.still.clock) / 1000) * this.pace;
      if (time < clipStart(this.clips, this.index + 1) - 0.008) {
        this.time = time;
        this.report();
        return;
      }
    }
    if (slot.want !== null || slot.el.seeking) return;

    const local = this.still ? Infinity : slot.el.currentTime;
    const speed = speedOf(clip);
    if (local < clip.out - 0.008 * speed && !slot.el.ended) {
      this.time = clipStart(this.clips, this.index) + Math.max(0, local - clip.in) / speed;
      this.report();
      return;
    }

    const next = this.clips[this.index + 1];
    if (!next) {
      this.time = totalDuration(this.clips);
      this.pause();
      this.report();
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
    this.dress(slot, index);
    this.reveal(slot);
    if (slot.el.paused || this.clips[index].freeze) this.start(slot);
    else this.still = null;
    this.prepareNext();
    this.report();
  }

  private prepareNext() {
    const clip = this.clips[this.index];
    const next = this.clips[this.index + 1];
    if (!next || (next.sourceId === clip.sourceId && Math.abs(next.in - clip.out) < 0.001)) return;
    const slot = this.slots[1 - this.active];
    slot.el.pause();
    this.dress(slot, this.index + 1);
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
    const source = this.sources.get(sourceId);
    // Ugyanannak a felvételnek is változhat a címe: közben elkészülhetett a könnyű előnézete.
    if (slot.sourceId !== sourceId || (source && slot.url !== source.url)) {
      if (!source) return;
      slot.sourceId = sourceId;
      slot.url = source.url;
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

  /** A darab hangja, sebessége és ráközelítése. */
  private dress(slot: Slot, index: number) {
    const clip = this.clips[index];
    // A külön mikrofon hangját más szólaltatja meg, olyankor a videóé hallgat.
    slot.quiet = this.silent || isMuted(clip) || this.sources.get(clip.sourceId)?.dub !== undefined;
    // Új videó betöltésekor a böngésző az alapértékre áll vissza, ezért azt is állítjuk.
    const rate = (clip.freeze ? 1 : speedOf(clip)) * this.pace;
    slot.el.defaultPlaybackRate = rate;
    slot.el.playbackRate = rate;
    slot.gain = gainOf(clip);
    this.loudness(slot, this.slots.indexOf(slot));
    slot.zoomed = this.plan[index] ?? false;
    slot.view = clip.view;
    slot.el.style.filter = clip.fixed ? '' : this.graded[clip.sourceId] ? `url(#grade-${clip.sourceId})` : this.look ? `url(#look-${this.look})` : '';
    this.frame(slot);
  }

  /** Igazítás és ráközelítés ugyanúgy, mint a mentésben: a kép kerete marad, csak a tartalma más. */
  private frame({ el, zoomed, view }: Slot) {
    const { clientWidth, clientHeight, videoWidth, videoHeight, style } = el;
    const near = focusView(this.near, this.time);
    const ghost = this.moving.find(({ from, to }) => this.time >= from && this.time < to);
    if ((!zoomed && !near && !ghost && isWhole(view)) || !videoWidth || !clientWidth) {
      style.transform = '';
      style.clipPath = '';
      return;
    }
    // A videó a dobozában középen áll, fekete sávokkal; a sávokra nem nőhet rá.
    const fit = Math.min(clientWidth / videoWidth, clientHeight / videoHeight);
    const [width, height] = [videoWidth * fit, videoHeight * fit];
    const [left, top] = [(clientWidth - width) / 2, (clientHeight - height) / 2];
    const own = viewMatrix(view ?? WHOLE_VIEW, width, height);
    const seen = near ? combine(viewMatrix(near, width, height), own) : own;
    const jump = zoomed ? ZOOM : 1;
    const placed = combine({ a: jump, b: 0, c: 0, d: jump, e: this.zoom.x * width * (1 - jump), f: this.zoom.y * height * (1 - jump) }, seen);
    const { x, scale } = ghost ? ghostMotion(ghost, this.time).base : { x: 0, scale: 1 };
    const { a, b, c, d, e, f } = ghost ? combine({ a: scale, b: 0, c: 0, d: scale, e: x * width + (width * (1 - scale)) / 2, f: (height * (1 - scale)) / 2 }, placed) : placed;
    style.transformOrigin = '0 0';
    style.transform = `matrix(${a}, ${b}, ${c}, ${d}, ${left + e - a * left - c * top}, ${top + f - b * left - d * top})`;
    // A vágást a böngésző az átalakítás előtt végzi: a keret sarkait vissza kell számolni a képre.
    const size = a * d - b * c;
    const corners = [[0, 0], [width, 0], [width, height], [0, height]].map(([x, y]) => (
      `${left + (d * (x - e) - c * (y - f)) / size}px ${top + (a * (y - f) - b * (x - e)) / size}px`));
    style.clipPath = `polygon(${corners.join(', ')})`;
  }

  /** Csak akkor váltunk képet, amikor az új már kész, így nem villan be fekete. */
  private reveal(slot: Slot) {
    if (slot !== this.slots[this.active] || slot.el.readyState < 2) return;
    this.slots[this.active].el.style.visibility = 'visible';
    this.slots[1 - this.active].el.style.visibility = 'hidden';
  }
}
