import {
  useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState,
  type CSSProperties, type PointerEvent as ReactPointerEvent, type Ref,
} from 'react';
import type { ThumbStore } from '../media/ThumbStore';
import type { WaveStore } from '../media/waves';
import { formatSpeed, formatTime } from '../model/format';
import { MIN_CLIP, clipLength, clipStart, gainOf, isMuted, speedOf, totalDuration } from '../model/timeline';
import type { Clip, Source } from '../model/types';
import { Icon, type IconName } from './icons';

export interface TimelineHandle {
  /** Lejátszás közben ez mozgatja a lejátszófejet, React-frissítés nélkül. */
  setTime(time: number): void;
  zoomBy(factor: number): void;
  fit(): void;
}

interface Props {
  ref: Ref<TimelineHandle>;
  clips: readonly Clip[];
  sources: Map<string, Source>;
  current: number;
  thumbs: ThumbStore;
  waves: WaveStore;
  /** Telefonon a lejátszófej középen áll, és a filmszalag mozog alatta. */
  centered: boolean;
  onScrub: (time: number) => void;
  onScrubStart: () => void;
  onTrimPreview: (index: number, edge: 'in' | 'out', value: number) => void;
  onTrim: (index: number, edge: 'in' | 'out', value: number) => void;
  onAdd: () => void;
  /** A darabok fölötti sávok: címek, bevágott képek. Az üres sáv nem foglal helyet. */
  lanes: readonly { icon: IconName; name: string; marks: readonly Mark[] }[];
  onMark: (id: string) => void;
  /** Hányadik darab elején van átúszás. */
  onDissolve: (index: number) => void;
}

/** Ami egyszerre látszik vagy szól, külön sorba kerül, különben eltakarnák egymást. */
function stacked(marks: readonly Mark[]): Mark[][] {
  const rows: Mark[][] = [];
  for (const mark of [...marks].sort((a, b) => a.from - b.from)) {
    const row = rows.find((r) => r[r.length - 1].to <= mark.from + 0.05);
    if (row) row.push(mark);
    else rows.push([mark]);
  }
  return rows;
}

export interface Mark {
  id: string;
  from: number;
  to: number;
  label: string;
}

const TILE = 104;
const MAX_PPS = 240;
const PAD = 22;
const TICKS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600];

interface TrimDrag {
  index: number;
  edge: 'in' | 'out';
  value: number;
}

export function Timeline(props: Props) {
  const { ref, clips, sources, current, thumbs, waves, centered, onScrub, onScrubStart, onTrimPreview, onTrim, onAdd, onMark, onDissolve } = props;
  const lanes = props.lanes.flatMap((lane) => stacked(lane.marks).map((marks) => ({ ...lane, marks })));
  const scroller = useRef<HTMLDivElement>(null);
  const playhead = useRef<HTMLDivElement>(null);
  const time = useRef(0);
  const expectedScroll = useRef(0);
  const fromScroll = useRef(false);
  const [width, setWidth] = useState(0);
  const [zoom, setZoom] = useState<number | null>(null); // null = a teljes hossz látszik
  const [scroll, setScroll] = useState(0);
  const [drag, setDrag] = useState<TrimDrag | null>(null);

  const total = totalDuration(clips);
  const pad = centered ? width / 2 : PAD;
  const addWidth = centered ? 0 : 70;
  const fitPps = total > 0 ? Math.max(0.01, (width - (centered ? 48 : 2 * PAD + addWidth)) / total) : 1;
  // Telefonon alapból nagyobb a nagyítás, mert ott görgetni a természetes.
  const defaultPps = centered ? Math.min(MAX_PPS, Math.max(fitPps, Math.min(24, fitPps * 3))) : Math.min(fitPps, MAX_PPS);
  const pps = zoom === null ? defaultPps : Math.min(MAX_PPS, Math.max(zoom, Math.min(fitPps, MAX_PPS)));

  useLayoutEffect(() => {
    const el = scroller.current!;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    setWidth(el.clientWidth);
    return () => observer.disconnect();
  }, []);

  const place = useCallback((t: number, follow: boolean) => {
    const el = scroller.current;
    if (!el || !playhead.current) return;
    time.current = t;
    if (centered) {
      // Ha épp a görgetés léptet, nem nyúlunk vissza: iPhone-on az megállítaná a lendületet.
      if (fromScroll.current) return;
      el.scrollLeft = t * pps;
      expectedScroll.current = el.scrollLeft;
      return;
    }
    const x = PAD + t * pps;
    playhead.current.style.transform = `translateX(${x}px)`;
    if (follow && (x < el.scrollLeft + 10 || x > el.scrollLeft + el.clientWidth - 40)) {
      el.scrollLeft = x - el.clientWidth * 0.2;
    }
  }, [centered, pps]);

  useImperativeHandle(ref, () => ({
    setTime: (t) => place(t, true),
    zoomBy: (factor) => setZoom(pps * factor),
    fit: () => setZoom(centered ? fitPps : null),
  }), [place, pps, centered, fitPps]);

  // Nagyításkor és átrendezéskor a lejátszófej a helyén marad a képernyőn.
  const previousPps = useRef(pps);
  useLayoutEffect(() => {
    const el = scroller.current!;
    if (!centered && previousPps.current !== pps) {
      const onScreen = PAD + time.current * previousPps.current - el.scrollLeft;
      el.scrollLeft = PAD + time.current * pps - onScreen;
    }
    previousPps.current = pps;
    place(Math.min(time.current, total), false);
  }, [pps, centered, width, total, place]);

  const onScroll = () => {
    const el = scroller.current!;
    setScroll(el.scrollLeft);
    if (!centered || drag || Math.abs(el.scrollLeft - expectedScroll.current) < 1.5) return;
    expectedScroll.current = el.scrollLeft;
    time.current = Math.min(Math.max(el.scrollLeft / pps, 0), total);
    fromScroll.current = true;
    onScrub(time.current);
    fromScroll.current = false;
  };

  // Ctrl + görgő (vagy érintőpadon csippentés): nagyítás. Sima görgő: vízszintes mozgás.
  useEffect(() => {
    const el = scroller.current!;
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        setZoom(pps * Math.exp(-event.deltaY * 0.004));
      } else if (Math.abs(event.deltaY) > Math.abs(event.deltaX) && el.scrollWidth > el.clientWidth) {
        event.preventDefault();
        el.scrollLeft += event.deltaY;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [pps]);

  // Csippentés telefonon.
  useEffect(() => {
    const el = scroller.current!;
    let base: { distance: number; pps: number } | null = null;
    const distance = (e: TouchEvent) => Math.hypot(
      e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY,
    );
    const start = (e: TouchEvent) => {
      if (e.touches.length === 2) base = { distance: distance(e), pps };
    };
    const moveTouch = (e: TouchEvent) => {
      if (!base || e.touches.length !== 2) return;
      e.preventDefault();
      setZoom(base.pps * (distance(e) / base.distance));
    };
    const end = () => { base = null; };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', moveTouch, { passive: false });
    el.addEventListener('touchend', end);
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', moveTouch);
      el.removeEventListener('touchend', end);
    };
  }, [pps]);

  const timeAt = (clientX: number) => {
    const el = scroller.current!;
    const x = clientX - el.getBoundingClientRect().left + el.scrollLeft - pad;
    return Math.min(Math.max(x / pps, 0), total);
  };

  const scrub = (event: ReactPointerEvent<HTMLDivElement>) => {
    onScrubStart();
    if (centered || event.button !== 0) return;
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const go = (e: { clientX: number }) => {
      const t = timeAt(e.clientX);
      place(t, false);
      onScrub(t);
    };
    go(event);
    const moveTo = (e: PointerEvent) => go(e);
    const stop = () => {
      target.removeEventListener('pointermove', moveTo);
      target.removeEventListener('pointerup', stop);
      target.removeEventListener('pointercancel', stop);
    };
    target.addEventListener('pointermove', moveTo);
    target.addEventListener('pointerup', stop);
    target.addEventListener('pointercancel', stop);
  };

  const startTrim = (event: ReactPointerEvent<HTMLElement>, index: number, edge: 'in' | 'out') => {
    event.stopPropagation();
    if (event.button !== 0) return;
    onScrubStart();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const clip = clips[index];
    const limit = sources.get(clip.sourceId)!.duration;
    const x0 = event.clientX;
    const speed = speedOf(clip);
    let value = clip[edge];
    const moveTo = (e: PointerEvent) => {
      const raw = clip[edge] + ((e.clientX - x0) / pps) * speed;
      value = edge === 'in'
        ? Math.min(Math.max(raw, 0), clip.out - MIN_CLIP * speed)
        : Math.max(Math.min(raw, limit), clip.in + MIN_CLIP * speed);
      setDrag({ index, edge, value });
      onTrimPreview(index, edge, value);
    };
    const finish = (commit: boolean) => {
      handle.removeEventListener('pointermove', moveTo);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', abort);
      setDrag(null);
      onTrim(index, edge, commit ? value : clip[edge]);
    };
    const up = () => finish(true);
    const abort = () => finish(false);
    handle.addEventListener('pointermove', moveTo);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', abort);
  };

  const viewFrom = scroll - pad - width * 0.5;
  const viewTo = scroll - pad + width * 1.5;
  const tick = TICKS.find((t) => t * pps >= 72) ?? 7200;
  const ticks: number[] = [];
  for (let t = Math.max(0, Math.floor(viewFrom / pps / tick) * tick); t <= total && t * pps <= viewTo; t += tick) ticks.push(t);

  return (
    <section className={`timeline${centered ? ' centered' : ''}`} aria-label="Idősáv">
      <div className="tl-scroll" ref={scroller} onScroll={onScroll}>
        <div className="tl-track" style={{ width: total * pps + 2 * pad + addWidth, '--lanes': lanes.length } as CSSProperties} onPointerDown={scrub}>
          <div className="tl-ruler" aria-hidden="true">
            {ticks.map((t) => <span key={t} style={{ left: pad + t * pps }}>{formatTime(t, tick < 1)}</span>)}
          </div>
          {lanes.map(({ icon, name, marks }, lane) => (
            <div key={lane} className={`tl-lane lane-${icon}`} style={{ '--lane': lane } as CSSProperties}>
              {marks.map(({ id, from, to, label }, n) => (
                <button type="button" key={`${id} ${n}`} style={{ left: pad + from * pps, width: Math.max((to - from) * pps - 3, 30) }}
                  aria-label={`${name} módosítása: ${label}`} onPointerDown={(e) => e.stopPropagation()} onClick={() => onMark(id)}>
                  <Icon name={icon} size={15} /><span>{label}</span>
                </button>
              ))}
            </div>
          ))}
          <div className="tl-clips">
            {clips.map((clip, i) => {
              let x = pad + clipStart(clips, i) * pps;
              let shown = clip;
              if (drag) {
                const delta = ((drag.value - clips[drag.index][drag.edge]) * pps) / speedOf(clips[drag.index]);
                if (i === drag.index) {
                  shown = { ...clip, [drag.edge]: drag.value };
                  if (drag.edge === 'in') x += delta;
                } else if (i > drag.index && drag.edge === 'out') {
                  x += delta;
                }
              }
              const source = sources.get(clip.sourceId)!;
              return (
                <ClipView key={clip.id} clip={shown} source={source} x={x} pps={pps} thumbs={thumbs} waves={waves}
                  viewFrom={viewFrom + pad} viewTo={viewTo + pad} current={i === current} label={`${i + 1}. ${source.name}`}
                  onTrimStart={(e, edge) => startTrim(e, i, edge)} />
              );
            })}
            {clips.map((clip, i) => i > 0 && clip.dissolve && (
              <button type="button" key={`d${clip.id}`} className="tl-dissolve" aria-label={`Átmenet módosítása a ${i + 1}. darab előtt`}
                style={{ left: pad + clipStart(clips, i) * pps }} onPointerDown={(e) => e.stopPropagation()} onClick={() => onDissolve(i)}><Icon name="dissolve" size={16} /></button>
            ))}
            {!centered && clips.length > 0 && (
              <button type="button" className="tl-add" aria-label="Videó hozzáadása a végére" style={{ left: pad + total * pps + 10 }}
                onPointerDown={(e) => e.stopPropagation()} onClick={onAdd}><Icon name="plus" size={26} /></button>
            )}
          </div>
          {!centered && <div className="playhead" ref={playhead} aria-hidden="true" />}
        </div>
      </div>
      {centered && <div className="playhead" ref={playhead} aria-hidden="true" />}
    </section>
  );
}

interface ClipViewProps {
  clip: Clip;
  source: Source;
  x: number;
  pps: number;
  thumbs: ThumbStore;
  waves: WaveStore;
  viewFrom: number;
  viewTo: number;
  current: boolean;
  label: string;
  onTrimStart: (event: ReactPointerEvent<HTMLElement>, edge: 'in' | 'out') => void;
}

function ClipView({ clip, source, x, pps, thumbs, waves, viewFrom, viewTo, current, label, onTrimStart }: ClipViewProps) {
  const width = clipLength(clip) * pps;
  /** Képpont a felvétel egy másodpercére; gyorsított darabnál sűrűbben követik egymást a képek. */
  const scale = pps / speedOf(clip);
  const step = TILE / scale;
  const tiles: number[] = [];
  // A képek a forrás idejéhez vannak rögzítve, így vágás közben nem ugrálnak.
  const from = Math.max(clip.in, clip.in + (viewFrom - x) / scale);
  const to = Math.min(clip.out, clip.in + (viewTo - x) / scale);
  for (let k = Math.floor(from / step); k * step < to; k++) tiles.push(k);

  const narrow = current && width < 84;
  return (
    <div className={`clip${current ? ' current' : ''}${narrow ? ' narrow' : ''}`} style={{ transform: `translateX(${x}px)`, width: Math.max(width - 3, 2) }}>
      <div className="clip-film">
        {tiles.map((k) => (
          <Tile key={k} left={(k * step - clip.in) * scale} source={source} thumbs={thumbs}
            time={Math.min((k + 0.5) * step, source.duration)} step={step} />
        ))}
        {source.hasAudio && !isMuted(clip) && tiles.map((k) => <Wave key={k} left={(k * step - clip.in) * scale} source={source} waves={waves} from={k * step} step={step} gain={gainOf(clip)} />)}
      </div>
      <div className="clip-head">
      {clip.speed && width > (current ? 96 : 40) && (
        <span className="clip-speed">{clip.freeze ? <Icon name="freeze" size={14} /> : <><Icon name="speed" size={14} />{formatSpeed(clip.speed)}</>}</span>
      )}
      {width > (current ? 130 : 64) && (
        <span className="clip-label">
          {isMuted(clip) && !clip.freeze && <Icon name="mute" size={15} />}
          <span className="clip-name">{label}</span>
          <span>{formatTime(clipLength(clip))}</span>
        </span>
      )}
      </div>
      {current && !clip.freeze && (['in', 'out'] as const).map((edge) => (
        <div key={edge} className={`handle ${edge}`} onPointerDown={(e) => onTrimStart(e, edge)}>
          <Icon name="grip" size={16} />
        </div>
      ))}
    </div>
  );
}

function Tile({ left, source, thumbs, time, step }: { left: number; source: Source; thumbs: ThumbStore; time: number; step: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => thumbs.request(source, time, step, (thumb) => {
    const el = canvas.current;
    if (!el) return;
    // Kitöltjük a csempét, a kép közepét mutatva.
    const scale = Math.max(el.width / thumb.width, el.height / thumb.height);
    const w = thumb.width * scale;
    const h = thumb.height * scale;
    el.getContext('2d')!.drawImage(thumb, (el.width - w) / 2, (el.height - h) / 2, w, h);
  }), [thumbs, source, time, step]);
  return <canvas ref={canvas} className="tile" width={TILE * 1.5} height={126} style={{ left, width: TILE + 0.5 }} />;
}

/** Ennyi képpontonként egy oszlop. */
const BAR = 3;

function Wave({ left, source, waves, from, step, gain }: { left: number; source: Source; waves: WaveStore; from: number; step: number; gain: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let frame = 0;
    const draw = () => {
      frame = 0;
      const el = canvas.current;
      if (!el) return;
      const context = el.getContext('2d')!;
      context.clearRect(0, 0, el.width, el.height);
      context.fillStyle = '#fff';
      const count = Math.ceil(TILE / BAR);
      for (let i = 0; i < count; i++) {
        const level = waves.height(source, from + (i / count) * step, Math.min(from + ((i + 1) / count) * step, source.duration));
        if (level === null) continue;
        const height = Math.max(1, Math.min(1, level * gain) ** 0.9 * el.height);
        context.fillRect((i * el.width) / count, el.height - height, (el.width / count) * 0.66, height);
      }
    };
    draw();
    // Egy széles csempéhez sok darab érkezhet egymás után: kockánként elég egyszer rajzolni.
    const cancel = waves.request(source, from, from + step, () => { frame ||= requestAnimationFrame(draw); });
    return () => {
      cancel();
      cancelAnimationFrame(frame);
    };
  }, [waves, source, from, step, gain]);
  return <canvas ref={canvas} className="wave" aria-hidden="true" width={TILE * 2} height={56} style={{ left, width: TILE + 0.5 }} />;
}
