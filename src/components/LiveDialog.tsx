import { useEffect, useRef, useState } from 'react';
import type { Drift, Source } from '../model/types';
import { Icon } from './icons';
import { useStage } from './useStage';

interface Props {
  value: Drift | null;
  frame: { source: Source; time: number };
  size: { width: number; height: number };
  /** Hány darab elég hosszú hozzá. */
  long: number;
  /** `all`: minden hosszabb darabra. */
  onSave: (drift: Drift | null, all: boolean) => void;
  onClose: () => void;
}

const STRENGTHS = [[1.05, 'Finom'], [1.1, 'Közepes'], [1.16, 'Erős']] as const;

/** Lassú közelítés és távolodás egy hosszú, egy helyből felvett beszéden, mintha operatőr mozgatná a kamerát. */
export function LiveDialog({ value, frame, size, long, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [draft, setDraft] = useState<Drift>(value ?? { kind: 'live', zoom: 1.1, x: 0.5, y: 0.42 });
  const [all, setAll] = useState(long > 1);
  useEffect(() => dialog.current?.showModal(), []);
  const half = 0.5 / draft.zoom;
  const keep = (v: number) => Math.min(1 - half, Math.max(half, v));
  const { width, height } = useStage(canvas, frame, size, (context) => {
    // Ennyi látszik, amikor a legközelebb van.
    const [x, y] = [(keep(draft.x) - half) * width, (keep(draft.y) - half) * height];
    context.fillStyle = 'rgb(13 21 27 / 0.45)';
    context.beginPath();
    context.rect(0, 0, width, height);
    context.rect(x, y, 2 * half * width, 2 * half * height);
    context.fill('evenodd');
    context.strokeStyle = '#ffffff';
    context.lineWidth = 4;
    context.strokeRect(x, y, 2 * half * width, 2 * half * height);
  }, [draft]);
  const done = (drift: Drift | null) => {
    onSave(drift, all);
    dialog.current?.close();
  };
  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="live-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="live-title">Élő közelítések</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <canvas ref={canvas} className="view-canvas draw" width={width} height={height} aria-label="Koppints az arcra" style={{ aspectRatio: `${width} / ${height}` }}
        onPointerDown={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setDraft({ ...draft, x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height });
        }} />
      <p className="note">Koppints az arcra. A kép 10 másodperc alatt a keretig közelít, aztán ugyanilyen lassan vissza, végig a darabon.</p>
      <fieldset className="sizes">
        <legend>Mennyire</legend>
        {STRENGTHS.map(([zoom, name]) => <button type="button" key={zoom} aria-pressed={draft.zoom === zoom} onClick={() => setDraft({ ...draft, zoom })}>{name}</button>)}
      </fieldset>
      {long > 1 && <label className="check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /><span><strong>Mind a {long} hosszabb darabon</strong><span>Azokon, amik legalább 5 másodpercesek.</span></span></label>}
      <p className="note">Mentéskor minden képkockát újra kell kódolni.</p>
      <div className="title-actions">
        {value && <button type="button" className="btn big" onClick={() => done(null)}><Icon name="trash" />Törlés</button>}
        <button type="button" className="btn primary big" onClick={() => done(draft)}><Icon name="check" />Kész</button>
      </div>
    </dialog>
  );
}
