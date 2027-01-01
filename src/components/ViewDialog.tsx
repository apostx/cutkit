import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { MOST_TILT, MOST_ZOOM, WHOLE_VIEW, isWhole, viewMatrix, type View } from '../model/view';
import type { Clip, Source } from '../model/types';
import { thumbnailFrame } from '../picture/thumbnail';
import { drawView } from '../picture/view';
import { Icon } from './icons';

interface Props {
  clip: Clip;
  source: Source;
  time: number;
  /** Ugyanebből a felvételből több darab is van. */
  several: boolean;
  onView: (view: View | null, all: boolean) => void;
  onClose: () => void;
}

/** Ferde kép kiegyenesítése és körbevágása: közelítés, húzással igazítva. */
export function ViewDialog({ clip, source, time, several, onView, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [frame, setFrame] = useState<OffscreenCanvas | null>(null);
  const [view, setView] = useState<View>(clip.view ?? WHOLE_VIEW);
  const held = useRef<{ x: number; y: number; view: View } | null>(null);
  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => {
    let stale = false;
    thumbnailFrame(source, time, 960).then((found) => { if (!stale) setFrame(found); }, () => {});
    return () => { stale = true; };
  }, [source, time]);
  useEffect(() => {
    if (!frame || !canvas.current) return;
    const { width, height } = frame;
    Object.assign(canvas.current, { width, height });
    const context = canvas.current.getContext('2d')!;
    drawView(context, frame, view, width, height);
    // Segédvonalak: a vízszinteshez van mihez igazítani.
    context.strokeStyle = 'rgb(255 255 255 / 0.55)';
    context.lineWidth = 2;
    context.beginPath();
    for (const k of [1 / 3, 2 / 3]) {
      context.moveTo(0, height * k);
      context.lineTo(width, height * k);
      context.moveTo(width * k, 0);
      context.lineTo(width * k, height);
    }
    context.stroke();
  }, [frame, view]);

  const drag = (event: PointerEvent<HTMLCanvasElement>) => {
    const start = held.current;
    if (!start || !frame) return;
    const box = event.currentTarget.getBoundingClientRect();
    const { width, height } = frame;
    const { a, b } = viewMatrix(start.view, width, height);
    const [dx, dy] = [((event.clientX - start.x) / box.width) * width, ((event.clientY - start.y) / box.height) * height];
    const size = a * a + b * b;
    const keep = (v: number) => Math.min(1, Math.max(0, v));
    setView({ ...start.view, x: keep(start.view.x - (a * dx + b * dy) / size / width), y: keep(start.view.y - (a * dy - b * dx) / size / height) });
  };
  const apply = (all: boolean) => {
    onView(isWhole(view) ? null : view, all);
    dialog.current?.close();
  };

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="view-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="view-title">Szintezés és körbevágás</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <canvas ref={canvas} className="view-canvas" aria-label="Az igazított kép" style={{ aspectRatio: `${source.width} / ${source.height}` }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          held.current = { x: e.clientX, y: e.clientY, view };
        }}
        onPointerMove={drag} onPointerUp={() => { held.current = null; }} onPointerCancel={() => { held.current = null; }} />
      <label className="slide">
        <span>Dőlés</span>
        <input type="range" aria-label="Dőlés" min={-MOST_TILT} max={MOST_TILT} step={0.1} value={view.tilt} onChange={(e) => setView({ ...view, tilt: Number(e.target.value) })} />
        <strong>{view.tilt.toLocaleString('hu', { maximumFractionDigits: 1 })}°</strong>
      </label>
      <label className="slide">
        <span>Közelítés</span>
        <input type="range" aria-label="Közelítés" min={1} max={MOST_ZOOM} step={0.01} value={view.zoom} onChange={(e) => setView({ ...view, zoom: Number(e.target.value) })} />
        <strong>{view.zoom.toLocaleString('hu', { maximumFractionDigits: 1 })}×</strong>
      </label>
      <p className="note">{view.zoom > 1.005 || view.tilt !== 0 ? 'Húzd a képet oda, ahol jó. ' : ''}{view.zoom > 2 ? 'Ekkora közelítésnél a kép már életlen lehet. ' : ''}Mentéskor minden képkockát újra kell kódolni.</p>
      <div className="title-actions">
        {!isWhole(view) && <button type="button" className="btn big" onClick={() => setView(WHOLE_VIEW)}>Alaphelyzet</button>}
        {several && <button type="button" className="btn big" onClick={() => apply(true)}>Az egész felvételre</button>}
        <button type="button" className="btn primary big" onClick={() => apply(false)}><Icon name="check" />Kész</button>
      </div>
    </dialog>
  );
}
