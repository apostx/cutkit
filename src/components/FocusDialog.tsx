import { useEffect, useRef, useState } from 'react';
import { FOCUS_LENGTHS, type Focus } from '../model/focus';
import { formatTime } from '../model/format';
import type { Source } from '../model/types';
import type { View } from '../model/view';
import { thumbnailFrame } from '../picture/thumbnail';
import { drawView } from '../picture/view';
import { Icon } from './icons';

type Draft = Pick<Focus, 'length' | 'x' | 'y' | 'zoom'>;

interface Props {
  value: Focus | null;
  at: number;
  frame: { source: Source; time: number; view: View | undefined };
  onSave: (draft: Draft) => void;
  onRemove: () => void;
  onClose: () => void;
}

/** Lágy ráközelítés egy koppintással kijelölt részletre. */
export function FocusDialog({ value, at, frame, onSave, onRemove, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [draft, setDraft] = useState<Draft>(value ?? { length: 5, x: 0.5, y: 0.5, zoom: 2 });
  const [picture, setPicture] = useState<OffscreenCanvas | null>(null);
  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => {
    let stale = false;
    thumbnailFrame(frame.source, frame.time, 960).then((found) => {
      if (stale) return;
      const straight = new OffscreenCanvas(found.width, found.height);
      drawView(straight.getContext('2d')!, found, frame.view, found.width, found.height);
      setPicture(straight);
    }, () => {});
    return () => { stale = true; };
  }, [frame.source, frame.time]);

  // Ennyi látszik majd a képből; a széleken túl nem mehet.
  const half = 0.5 / draft.zoom;
  const keep = (v: number) => Math.min(1 - half, Math.max(half, v));
  const [x, y] = [keep(draft.x), keep(draft.y)];
  useEffect(() => {
    const el = canvas.current;
    if (!picture || !el) return;
    const { width, height } = picture;
    Object.assign(el, { width, height });
    const context = el.getContext('2d')!;
    context.drawImage(picture, 0, 0);
    context.fillStyle = 'rgb(13 21 27 / 0.55)';
    context.beginPath();
    context.rect(0, 0, width, height);
    context.rect((x - half) * width, (y - half) * height, 2 * half * width, 2 * half * height);
    context.fill('evenodd');
    context.strokeStyle = '#ffffff';
    context.lineWidth = 4;
    context.strokeRect((x - half) * width, (y - half) * height, 2 * half * width, 2 * half * height);
  }, [picture, x, y, half]);

  const held = useRef(false);
  const aim = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setDraft({ ...draft, x: Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)), y: Math.min(1, Math.max(0, (e.clientY - box.top) / box.height)) });
  };

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="focus-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="focus-title">Ráközelítés egy részletre</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <canvas ref={canvas} className="view-canvas draw" aria-label="Koppints a részletre" style={{ aspectRatio: `${frame.source.width} / ${frame.source.height}` }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          held.current = true;
          aim(e);
        }}
        onPointerMove={(e) => { if (held.current) aim(e); }} onPointerUp={() => { held.current = false; }} onPointerCancel={() => { held.current = false; }} />
      <p className="note">Koppints arra, amit mutatni szeretnél. A kép lágyan odaúszik, majd vissza.</p>
      <label className="slide">
        <span>Közelítés</span>
        <input type="range" aria-label="Közelítés" min={1.2} max={4} step={0.1} value={draft.zoom} onChange={(e) => setDraft({ ...draft, zoom: Number(e.target.value) })} />
        <strong>{draft.zoom.toLocaleString('hu', { maximumFractionDigits: 1 })}×</strong>
      </label>
      <fieldset className="sizes">
        <legend>Meddig maradjon ott</legend>
        {FOCUS_LENGTHS.map((s) => <button type="button" key={s} aria-pressed={draft.length === s} onClick={() => setDraft({ ...draft, length: s })}>{s} mp</button>)}
      </fieldset>
      <p className="note">{draft.zoom > 2.5 && frame.source.height < 2000 ? 'Ekkora közelítésnél a kép már életlen lehet. ' : ''}Mentéskor minden képkockát újra kell kódolni.</p>
      <div className="title-actions">
        {value && <button type="button" className="btn big" onClick={() => { onRemove(); dialog.current?.close(); }}><Icon name="trash" />Törlés</button>}
        <button type="button" className="btn primary big" onClick={() => { onSave({ ...draft, x, y }); dialog.current?.close(); }}><Icon name="check" />{value ? 'Kész' : `Beteszem ide: ${formatTime(at)}`}</button>
      </div>
    </dialog>
  );
}
