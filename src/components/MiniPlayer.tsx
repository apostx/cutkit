import { useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react';
import { formatTime } from '../model/format';
import { mainSourceId, totalDuration } from '../model/timeline';
import type { Clip, Source } from '../model/types';
import { NO_ZOOM } from '../model/zoom';
import { PreviewPlayer } from '../player/PreviewPlayer';
import { Icon } from './icons';

export interface MiniPlayerHandle {
  seek(time: number): void;
}

interface Props {
  ref?: Ref<MiniPlayerHandle>;
  clips: readonly Clip[];
  sources: Map<string, Source>;
  time: number;
  onTime: (time: number) => void;
  onPlaying?: (playing: boolean) => void;
  onPoint?: (x: number) => void;
  /** A kép fölé kerülő jelölések. */
  children?: ReactNode;
}

/** Kis lejátszó a mentőlapon: ezzel lehet képkockát vagy szakaszt választani. */
export function MiniPlayer({ ref, clips, sources, time, onTime, onPlaying, onPoint, children }: Props) {
  const player = useRef<PreviewPlayer | null>(null);
  const [playing, setPlaying] = useState(false);
  const callbacks = useRef({ onTime, onPlaying });
  callbacks.current = { onTime, onPlaying };
  const start = useRef(time);
  const total = totalDuration(clips);
  const first = sources.get(mainSourceId(clips))!;

  const stage = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    const [a, b] = node.querySelectorAll('video');
    const p = new PreviewPlayer(a, b);
    p.onTime = (t) => callbacks.current.onTime(t);
    p.onPlaying = (value) => {
      setPlaying(value);
      callbacks.current.onPlaying?.(value);
    };
    player.current = p;
    return () => {
      p.destroy();
      player.current = null;
    };
  }, []);
  useImperativeHandle(ref, () => ({
    seek: (t) => {
      player.current?.pause();
      player.current?.seek(t);
    },
  }), []);
  useEffect(() => player.current?.setTimeline(clips, sources, start.current, NO_ZOOM), [clips, sources]);

  return (
    <div className="mini">
      <div className="mini-stage" ref={stage} style={{ aspectRatio: `${first.width} / ${first.height}`, width: `min(100%, ${(38 * first.width) / first.height}dvh)` }}
        onClick={onPoint && ((e) => {
          const box = e.currentTarget.getBoundingClientRect();
          onPoint((e.clientX - box.left) / box.width);
        })}>
        <video muted />
        <video muted />
        {children}
      </div>
      <div className="mini-controls">
        <button type="button" className="round" aria-label={playing ? 'Szünet' : 'Lejátszás'} onClick={() => (playing ? player.current?.pause() : player.current?.play())}>
          <Icon name={playing ? 'pause' : 'play'} size={20} />
        </button>
        <input type="range" min={0} max={total} step={0.01} value={time} aria-label="Hely a videóban" aria-valuetext={formatTime(time)}
          onChange={(e) => {
            player.current?.pause();
            player.current?.seek(Number(e.target.value));
          }} />
        <span className="mini-time">{formatTime(time)}</span>
      </div>
    </div>
  );
}
