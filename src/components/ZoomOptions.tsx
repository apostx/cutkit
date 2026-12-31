import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { openMedia } from '../media/open';
import type { Segment, Source } from '../model/types';
import { zoomPlan, zoomWindow, type Zoom } from '../model/zoom';
import { grabFrame } from '../picture/preview';

interface Props {
  segments: Segment[];
  sources: Map<string, Source>;
  jumps: number;
  value: Zoom;
  onChange: (value: Zoom) => void;
}

const clamp = (x: number) => Math.min(1, Math.max(0, x));

export function ZoomOptions({ segments, sources, jumps, value, onChange }: Props) {
  return (
    <fieldset className="sound">
      <legend>Vágások elrejtése</legend>
      <label className="check">
        <input type="checkbox" checked={value.on} onChange={(e) => onChange({ ...value, on: e.target.checked })} />
        <span>
          <strong>Váltakozó ráközelítés</strong>
          <span>{jumps === 1 ? 'A vágásnál' : `Mind a ${jumps} vágásnál`} kicsit vált a kép, így nem tűnik ugrásnak. A lejátszóban is látszik.</span>
        </span>
      </label>
      {value.on && <Focus segments={segments} sources={sources} value={value} onChange={onChange} />}
    </fieldset>
  );
}

/** Az első közelített darab képe; koppintással megadható, hová közelítsen. */
function Focus({ segments, sources, value, onChange }: Omit<Props, 'jumps'>) {
  const [frame, setFrame] = useState<OffscreenCanvas | null>(null);
  const [failed, setFailed] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const picture = useRef<HTMLSpanElement>(null);
  const target = useMemo(() => segments[Math.max(0, zoomPlan(segments).indexOf(true))], [segments]);

  useEffect(() => {
    let stale = false;
    (async () => {
      const media = await openMedia(sources.get(target.sourceId)!.file);
      try {
        return await grabFrame(media.video, target.in + 0.01, 960);
      } finally {
        media.input.dispose();
      }
    })().then((f) => { if (!stale) setFrame(f); }, () => { if (!stale) setFailed(true); });
    return () => { stale = true; };
  }, [target, sources]);
  useEffect(() => {
    if (!frame) return;
    canvas.current!.getContext('2d')!.drawImage(frame, 0, 0);
    canvas.current!.scrollIntoView({ block: 'center' });
  }, [frame]);

  if (failed) return null;
  if (!frame) return <div className="compare compare-wait">Betöltöm a képet…</div>;

  const pick = (event: MouseEvent<HTMLButtonElement>) => {
    if (event.detail === 0) return; // billentyűzetről a nyilak mozgatják
    const box = picture.current!.getBoundingClientRect();
    onChange({ ...value, x: clamp((event.clientX - box.left) / box.width), y: clamp((event.clientY - box.top) / box.height) });
  };
  const nudge = (event: KeyboardEvent) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step) return;
    event.preventDefault();
    onChange({ ...value, x: clamp(value.x + step[0] * 0.05), y: clamp(value.y + step[1] * 0.05) });
  };
  const { left, top, size } = zoomWindow(value);
  const percent = (x: number) => `${x * 100}%`;
  return (
    <>
      <button type="button" className="focus" aria-label="A közelítés helye. Koppints a képre, vagy mozgasd a nyilakkal." onClick={pick} onKeyDown={nudge}>
        <span className="focus-frame" ref={picture} style={{ aspectRatio: `${frame.width} / ${frame.height}`, width: `min(100%, ${(40 * frame.width) / frame.height}dvh)` }}>
          <canvas ref={canvas} width={frame.width} height={frame.height} />
          <span className="window" style={{ left: percent(left), top: percent(top), width: percent(size), height: percent(size) }} />
          <span className="point" style={{ left: percent(value.x), top: percent(value.y) }} />
        </span>
      </button>
      <p className="note">Koppints oda, ahová közelítsen, például az arcra.</p>
    </>
  );
}
