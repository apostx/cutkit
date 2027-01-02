import { useCallback, useContext, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { formatTime } from '../model/format';
import { mainSourceId, totalDuration } from '../model/timeline';
import type { PlacedCover } from '../model/covers';
import type { Clip, Source } from '../model/types';
import { NO_ZOOM } from '../model/zoom';
import { CoverLayer } from '../player/CoverLayer';
import { placeBridges } from '../model/bridges';
import { PreviewPlayer } from '../player/PreviewPlayer';
import { SoundPlayer } from '../player/SoundPlayer';
import { Icon } from './icons';
import { PLAIN_TINT } from '../model/grade';
import { LookContext } from './Looks';

export interface MiniPlayerHandle {
  /** Odaugrik és megáll. */
  seek(time: number): void;
  /** Odaugrik, és ha épp ment, megy tovább. */
  jump(time: number): void;
  play(): void;
  pause(): void;
}

interface Props {
  ref?: Ref<MiniPlayerHandle>;
  clips: readonly Clip[];
  sources: Map<string, Source>;
  time: number;
  onTime: (time: number) => void;
  onPlaying?: (playing: boolean) => void;
  /** Koppintás a képen, a szélesség és magasság arányában. */
  onPoint?: (x: number, y: number) => void;
  /** Kitakart részletek. */
  covers?: readonly PlacedCover[];
  silent?: boolean;
  /** A felvétel eredeti képe, igazítás és színstílus nélkül: ahol a koppintás helye a felvételhez tartozik. */
  raw?: boolean;
  /** A nézés sebessége. */
  rate?: number;
  /** Csak a kép, kezelőgombok nélkül. */
  bare?: boolean;
  /** A kép fölé kerülő jelölések. */
  children?: ReactNode;
}

/** Kis lejátszó a mentőlapon: ezzel lehet képkockát vagy szakaszt választani. */
export function MiniPlayer({ ref, clips, sources, time, onTime, onPlaying, onPoint, covers, silent = false, raw = false, rate = 1, bare = false, children }: Props) {
  const player = useRef<PreviewPlayer | null>(null);
  const [playing, setPlaying] = useState(false);
  const callbacks = useRef({ onTime, onPlaying });
  callbacks.current = { onTime, onPlaying };
  const start = useRef(time);
  const coverLayer = useRef<CoverLayer | null>(null);
  /** A külön mikrofonok hangja. */
  const dubbing = useRef<SoundPlayer | null>(null);
  const latest = useRef(time);
  latest.current = time;
  const total = totalDuration(clips);
  const first = sources.get(mainSourceId(clips))!;

  const stage = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    const [a, b] = node.querySelectorAll('video');
    const p = new PreviewPlayer(a, b);
    p.silent = silent;
    const sound = new SoundPlayer();
    dubbing.current = silent ? null : sound;
    p.onTime = (t) => {
      dubbing.current?.sync(t);
      p.volume = dubbing.current?.videoVolume(t) ?? 1;
      callbacks.current.onTime(t);
    };
    p.onPlaying = (value) => {
      setPlaying(value);
      if (value) dubbing.current?.play(latest.current);
      else dubbing.current?.pause();
      callbacks.current.onPlaying?.(value);
    };
    player.current = p;
    const layer = new CoverLayer(node.querySelector('.covers')!);
    coverLayer.current = layer;
    return () => {
      p.destroy();
      layer.destroy();
      sound.destroy();
      dubbing.current = null;
      player.current = null;
    };
  }, []);
  useEffect(() => coverLayer.current?.set(covers ?? [], first.width / first.height), [covers, first]);
  useEffect(() => coverLayer.current?.draw(time, player.current?.visible), [time]);
  useEffect(() => dubbing.current?.set({ clips, sources, sounds: [], bridges: placeBridges(clips) }), [clips, sources]);
  useEffect(() => {
    if (player.current) player.current.rate = rate;
    if (dubbing.current) dubbing.current.rate = rate;
  }, [rate]);
  useImperativeHandle(ref, () => ({
    play: () => player.current?.play(),
    pause: () => player.current?.pause(),
    jump: (t) => {
      player.current?.seek(t);
      if (dubbing.current && player.current?.isPlaying) dubbing.current.play(t);
    },
    seek: (t) => {
      player.current?.pause();
      player.current?.seek(t);
    },
  }), []);
  const tint = useContext(LookContext);
  const shown = useMemo(() => (raw ? clips.map(({ view: _, ...clip }) => clip) : clips), [clips, raw]);
  useEffect(() => player.current?.setTimeline(shown, sources, start.current, NO_ZOOM, raw ? PLAIN_TINT : tint), [shown, sources, tint, raw]);

  return (
    <div className="mini">
      <div className="mini-stage" ref={stage} style={{ aspectRatio: `${first.width} / ${first.height}`, width: `min(100%, ${(32 * first.width) / first.height}dvh)` }}
        onClick={onPoint && ((e) => {
          const box = e.currentTarget.getBoundingClientRect();
          onPoint((e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height);
        })}>
        <video muted />
        <video muted />
        <div className="covers" />
        {children}
      </div>
      {!bare && <div className="mini-controls">
        <button type="button" className="round" aria-label={playing ? 'Szünet' : 'Lejátszás'} onClick={() => (playing ? player.current?.pause() : player.current?.play())}>
          <Icon name={playing ? 'pause' : 'play'} size={20} />
        </button>
        <input type="range" min={0} max={total} step={0.01} value={time} aria-label="Hely a videóban" aria-valuetext={formatTime(time)}
          onChange={(e) => {
            player.current?.pause();
            player.current?.seek(Number(e.target.value));
          }} />
        <span className="mini-time">{formatTime(time)}</span>
      </div>}
    </div>
  );
}
