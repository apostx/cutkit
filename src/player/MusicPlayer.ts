import { songPosition, type MusicPlan, type Song } from '../audio/music';

/** Ennél nagyobb elcsúszásnál a zenét a helyére ugratjuk. */
const DRIFT = 0.25;

/** A háttérzene a lejátszóban: követi az idősávot, és ugyanúgy halkul, mint a kész videóban. */
export class MusicPlayer {
  private readonly el = new Audio();
  private context: AudioContext | null = null;
  private gain: GainNode | null = null;
  private url: string | null = null;
  private file: File | null = null;
  private song: Song | null = null;
  private plan: MusicPlan | null = null;
  private playing = false;

  constructor() {
    this.el.preload = 'auto';
  }

  set(music: (Song & { file: File }) | null, plan: MusicPlan | null) {
    this.song = music;
    this.plan = plan;
    if (this.file === (music?.file ?? null)) return;
    this.file = music?.file ?? null;
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = music && URL.createObjectURL(music.file);
    if (this.url) {
      this.el.src = this.url;
    } else {
      this.el.pause();
      this.el.removeAttribute('src');
      this.el.load();
    }
  }

  /** Lejátszáskor hívandó, még a kattintás közben: az iPhone csak akkor engedi elindítani a hangot. */
  play(time: number) {
    if (!this.song || !this.plan) return;
    this.playing = true;
    if (!this.context) {
      this.context = new AudioContext();
      this.gain = this.context.createGain();
      this.gain.gain.value = 0;
      // Az iPhone nem engedi állítani a lejátszó hangerejét, ezért az erősítés külön lépés.
      this.context.createMediaElementSource(this.el).connect(this.gain).connect(this.context.destination);
    }
    void this.context.resume();
    this.el.play().catch(() => {});
    this.sync(time);
  }

  pause() {
    this.playing = false;
    this.el.pause();
    this.gain?.gain.setValueAtTime(0, this.context!.currentTime);
  }

  sync(time: number) {
    const { song, plan, el, gain, context } = this;
    if (!this.playing || !song || !plan || !gain || !context) return;
    gain.gain.setTargetAtTime(plan.gainAt(time), context.currentTime, 0.02);
    if (time < plan.start || time > plan.end) {
      if (!el.paused) el.pause();
      return;
    }
    const wanted = songPosition(song, time - plan.start, plan.layout);
    if (wanted === null) {
      if (!el.paused) el.pause();
      return;
    }
    if (el.readyState > 0 && !el.seeking && Math.abs(el.currentTime - wanted) > DRIFT) el.currentTime = wanted;
    if (el.paused) el.play().catch(() => {});
  }

  destroy() {
    this.pause();
    this.set(null, null);
    void this.context?.close();
  }
}

/** Több, egymást váltó zene lejátszása. */
export class SongsPlayer {
  private readonly players: MusicPlayer[] = [];

  set(songs: readonly { song: Song & { file: File }; plan: MusicPlan }[]) {
    while (this.players.length < songs.length) this.players.push(new MusicPlayer());
    this.players.splice(songs.length).forEach((player) => player.destroy());
    this.players.forEach((player, i) => player.set(songs[i].song, songs[i].plan));
  }

  play(time: number) {
    this.players.forEach((player) => player.play(time));
  }

  pause() {
    this.players.forEach((player) => player.pause());
  }

  sync(time: number) {
    this.players.forEach((player) => player.sync(time));
  }

  destroy() {
    this.players.splice(0).forEach((player) => player.destroy());
  }
}
