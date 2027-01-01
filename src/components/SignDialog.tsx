import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { formatTime } from '../model/format';
import { DEFAULT_COLOR, TITLE_COLORS, TITLE_LENGTHS, type Sign, type SignShape, type TitleLook } from '../model/titles';
import type { Source } from '../model/types';
import { thumbnailFrame } from '../picture/thumbnail';
import { paintTitle } from '../picture/titles';
import { Icon, type IconName } from './icons';

export type SignDraft = TitleLook & { length: number };

interface Props {
  value: SignDraft | null;
  at: number;
  /** A kép, amire rajzol. */
  frame: { source: Source; time: number };
  /** A legutóbb választott szín. */
  color: string | undefined;
  onSave: (draft: SignDraft) => void;
  onRemove: () => void;
  onClose: () => void;
}

const SHAPES: [SignShape, string, IconName][] = [['arrow', 'Nyíl', 'arrow'], ['circle', 'Karika', 'circle'], ['box', 'Keret', 'box']];
const EMPTY: Sign = { shape: 'arrow', x1: 0.3, y1: 0.7, x2: 0.48, y2: 0.52 };

/** Nyíl, karika vagy keret a képre, ujjal vagy egérrel megrajzolva. */
export function SignDialog({ value, at, frame, color, onSave, onRemove, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [draft, setDraft] = useState<SignDraft>(value ?? { style: 'sign', text: 'Jelölés', sub: '', color: color ?? DEFAULT_COLOR.sign, length: 3, sign: EMPTY });
  const [picture, setPicture] = useState<OffscreenCanvas | null>(null);
  const drawing = useRef(false);
  const sign = draft.sign!;
  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => {
    let stale = false;
    thumbnailFrame(frame.source, frame.time, 960).then((found) => { if (!stale) setPicture(found); }, () => {});
    return () => { stale = true; };
  }, [frame.source, frame.time]);
  useEffect(() => {
    const el = canvas.current;
    if (!picture || !el) return;
    Object.assign(el, { width: picture.width, height: picture.height });
    const context = el.getContext('2d')!;
    context.drawImage(picture, 0, 0);
    const { canvas: image, x, y } = paintTitle(draft, picture.width, picture.height);
    context.drawImage(image, x, y);
  }, [picture, draft]);

  const point = (event: PointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const keep = (v: number) => Math.min(1, Math.max(0, v));
    return { x: keep((event.clientX - box.left) / box.width), y: keep((event.clientY - box.top) / box.height) };
  };
  const draw = (change: Partial<Sign>) => setDraft((old) => ({ ...old, sign: { ...old.sign!, ...change } }));

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="sign-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="sign-title">Nyíl és karika</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <fieldset className="sizes">
        <legend>Alak</legend>
        {SHAPES.map(([shape, label, icon]) => <button type="button" key={shape} aria-pressed={sign.shape === shape} onClick={() => draw({ shape })}><Icon name={icon} size={20} /> {label}</button>)}
      </fieldset>
      <canvas ref={canvas} className="view-canvas draw" aria-label="Rajzolj a képre" style={{ aspectRatio: `${frame.source.width} / ${frame.source.height}` }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drawing.current = true;
          const { x, y } = point(e);
          draw({ x1: x, y1: y, x2: x, y2: y });
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const { x, y } = point(e);
          draw({ x2: x, y2: y });
        }}
        onPointerUp={() => { drawing.current = false; }} onPointerCancel={() => { drawing.current = false; }} />
      <p className="note">{sign.shape === 'arrow' ? 'Húzd végig a képen: ahonnan indítod, onnan mutat oda, ahol elengeded.' : 'Húzd végig a képen az egyik sarkától a másikig.'}</p>
      <div className="title-row">
        <fieldset className="sizes">
          <legend>Meddig látszik</legend>
          {TITLE_LENGTHS.map((length) => <button type="button" key={length} aria-pressed={draft.length === length} onClick={() => setDraft({ ...draft, length })}>{length} mp</button>)}
        </fieldset>
        <fieldset className="swatches">
          <legend>Szín</legend>
          {TITLE_COLORS.map(([hex, name]) => <button type="button" key={hex} aria-label={name} aria-pressed={draft.color === hex} style={{ background: hex }} onClick={() => setDraft({ ...draft, color: hex })} />)}
        </fieldset>
      </div>
      <div className="title-actions">
        {value && <button type="button" className="btn big" onClick={() => { onRemove(); dialog.current?.close(); }}><Icon name="trash" />Törlés</button>}
        <button type="button" className="btn primary big" disabled={Math.hypot(sign.x2 - sign.x1, sign.y2 - sign.y1) < 0.02} onClick={() => { onSave(draft); dialog.current?.close(); }}>
          <Icon name="check" />{value ? 'Kész' : `Beteszem ide: ${formatTime(at)}`}
        </button>
      </div>
    </dialog>
  );
}
