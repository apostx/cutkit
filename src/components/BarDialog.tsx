import { useEffect, useRef, useState } from 'react';
import { TITLE_COLORS } from '../model/titles';
import type { Source } from '../model/types';
import { drawBar, type ProgressBar } from '../picture/bar';
import { containBox } from '../picture/fill';
import { thumbnailFrame } from '../picture/thumbnail';
import { Icon } from './icons';

interface Props {
  value: ProgressBar | null;
  frame: { source: Source; time: number };
  size: { width: number; height: number };
  onSave: (bar: ProgressBar | null) => void;
  onClose: () => void;
}

/** Vékony csík a kép szélén: mutatja, hol tart a videó. */
export function BarDialog({ value, frame, size, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [draft, setDraft] = useState<ProgressBar>(value ?? { color: '#ff5a36', place: 'bottom' });
  const [picture, setPicture] = useState<OffscreenCanvas | null>(null);
  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => {
    let stale = false;
    thumbnailFrame(frame.source, frame.time, 960).then((found) => { if (!stale) setPicture(found); }, () => {});
    return () => { stale = true; };
  }, [frame.source, frame.time]);
  const [width, height] = [960, Math.round((960 * size.height) / size.width)];
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    context.fillStyle = '#0d151b';
    context.fillRect(0, 0, width, height);
    if (picture) {
      const box = containBox(picture.width / picture.height, width, height);
      context.drawImage(picture, box.x, box.y, box.width, box.height);
    }
    drawBar(context, draft, 0.4, width, height);
  }, [picture, draft, height]);

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="bar-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="bar-title">Haladásjelző csík</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <canvas ref={canvas} className="title-preview" width={width} height={height} role="img" aria-label="Előnézet" style={{ aspectRatio: `${width} / ${height}`, width: `min(100%, ${(26 * width) / height}dvh)` }} />
      <fieldset className="sizes">
        <legend>Hol legyen</legend>
        <button type="button" aria-pressed={draft.place === 'bottom'} onClick={() => setDraft({ ...draft, place: 'bottom' })}>Alul</button>
        <button type="button" aria-pressed={draft.place === 'top'} onClick={() => setDraft({ ...draft, place: 'top' })}>Felül</button>
      </fieldset>
      <fieldset className="swatches">
        <legend>Szín</legend>
        {TITLE_COLORS.map(([hex, name]) => <button type="button" key={hex} aria-label={name} aria-pressed={draft.color === hex} style={{ background: hex }} onClick={() => setDraft({ ...draft, color: hex })} />)}
      </fieldset>
      <p className="note">Főleg rövid videónál és Shortsnál hasznos. A YouTube lejátszójának saját csíkja is van alul, ezért hosszú videónál inkább felülre tedd. Mentéskor minden képkockát újra kell kódolni.</p>
      <div className="title-actions">
        {value && <button type="button" className="btn big" onClick={() => { onSave(null); dialog.current?.close(); }}><Icon name="trash" />Törlés</button>}
        <button type="button" className="btn primary big" onClick={() => { onSave(draft); dialog.current?.close(); }}><Icon name="check" />Kész</button>
      </div>
    </dialog>
  );
}
