import { useEffect, useRef, useState } from 'react';
import { canWiden, frameSize, type Frame } from '../model/frame';
import type { Source } from '../model/types';
import { containBox, drawFitted } from '../picture/fill';
import { thumbnailFrame } from '../picture/thumbnail';
import { Icon } from './icons';

interface Props {
  value: Frame;
  /** A fő felvétel: ennek az alakja az alap. */
  main: Source;
  /** A minta: egy olyan darab, ami mellett sáv lenne, vagy a mostani. */
  frame: { source: Source; time: number };
  onSave: (frame: Frame) => void;
  onClose: () => void;
}

/** A kész videó alakja, és hogy a más alakú képek szélén mi legyen. */
export function FrameDialog({ value, main, frame, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  // Aki ide jön, annak valószínűleg a fekete sávok zavarják.
  const [draft, setDraft] = useState<Frame>({ shape: value.shape === 'auto' && canWiden(main) ? 'wide' : value.shape, edges: 'blur' });
  const [picture, setPicture] = useState<OffscreenCanvas | null>(null);
  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => {
    let stale = false;
    thumbnailFrame(frame.source, frame.time, 960).then((found) => { if (!stale) setPicture(found); }, () => {});
    return () => { stale = true; };
  }, [frame.source, frame.time]);
  const size = frameSize(main, draft);
  const [width, height] = [960, Math.round((960 * size.height) / size.width)];
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context || !picture) return;
    context.fillStyle = '#000';
    context.fillRect(0, 0, width, height);
    if (draft.edges === 'blur') drawFitted(context, picture, picture.width, picture.height, width, height);
    else {
      const box = containBox(picture.width / picture.height, width, height);
      context.drawImage(picture, box.x, box.y, box.width, box.height);
    }
  }, [picture, draft, width, height]);

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="frame-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="frame-title">Kép alakja és szélei</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <canvas ref={canvas} className="title-preview" width={width} height={height} role="img" aria-label="Így fog kinézni" style={{ aspectRatio: `${width} / ${height}`, width: `min(100%, ${(32 * width) / height}dvh)` }} />
      {canWiden(main) && (
        <fieldset className="sizes">
          <legend>Kép alakja</legend>
          <button type="button" aria-pressed={draft.shape === 'wide'} onClick={() => setDraft({ ...draft, shape: 'wide' })}>Fekvő, 16:9</button>
          <button type="button" aria-pressed={draft.shape === 'auto'} onClick={() => setDraft({ ...draft, shape: 'auto' })}>Ahogy felvettem</button>
        </fieldset>
      )}
      <fieldset className="sizes">
        <legend>A kép mellett</legend>
        <button type="button" aria-pressed={draft.edges === 'blur'} onClick={() => setDraft({ ...draft, edges: 'blur' })}>A kép elmosva</button>
        <button type="button" aria-pressed={draft.edges === 'black'} onClick={() => setDraft({ ...draft, edges: 'black' })}>Fekete sáv</button>
      </fieldset>
      <p className="note">Az egész videóra érvényes. Mentéskor minden képkockát újra kell kódolni.</p>
      <button type="button" className="btn primary big" onClick={() => { onSave(draft); dialog.current?.close(); }}><Icon name="check" />Beállítom</button>
    </dialog>
  );
}
