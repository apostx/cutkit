import { useEffect, useRef, useState } from 'react';
import { formatTime } from '../model/format';
import type { StickerKind, TitleLook } from '../model/titles';
import type { Source } from '../model/types';
import { Icon } from './icons';
import { useTitlePreview } from './useStage';

type Draft = TitleLook & { length: number };

interface Props {
  value: Draft | null;
  at: number;
  frame: { source: Source; time: number };
  size: { width: number; height: number };
  onSave: (draft: Draft) => void;
  onRemove: () => void;
  onClose: () => void;
}

const KINDS: [StickerKind, string][] = [['subscribe', 'Feliratkozás'], ['like', 'Tetszik'], ['both', 'Mindkettő']];
/** Ennyi idő kell, hogy a megnyomás és az eredménye is látsszon. */
const LENGTH: Record<StickerKind, number> = { subscribe: 4, like: 3.5, both: 5 };

/** „Tetszik” és „Feliratkozás” gomb, amit egy kurzor meg is nyom a képen. */
export function StickerDialog({ value, at, frame, size, onSave, onRemove, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [draft, setDraft] = useState<Draft>(value ?? { style: 'sticker', sticker: 'both', text: 'Feliratkozás', sub: 'Feliratkoztál', color: '#ff5a36', length: LENGTH.both });
  useEffect(() => dialog.current?.showModal(), []);
  const { width, height } = useTitlePreview(canvas, draft, draft.length, frame, size);
  const kind = draft.sticker ?? 'subscribe';

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="sticker-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="sticker-title">Tetszik és Feliratkozás</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <canvas ref={canvas} className="title-preview" width={width} height={height} role="img" aria-label="Előnézet" style={{ aspectRatio: `${width} / ${height}`, width: `min(100%, ${(30 * width) / height}dvh)` }} />
      <fieldset className="sizes">
        <legend>Melyik gomb</legend>
        {KINDS.map(([id, label]) => <button type="button" key={id} aria-pressed={kind === id} onClick={() => setDraft({ ...draft, sticker: id, length: LENGTH[id] })}>{label}</button>)}
      </fieldset>
      {kind !== 'like' && (
        <div className="title-row">
          <label className="field"><span>A gombon</span><input type="text" value={draft.text} maxLength={20} placeholder="Feliratkozás" onChange={(e) => setDraft({ ...draft, text: e.target.value })} /></label>
          <label className="field"><span>Megnyomás után</span><input type="text" value={draft.sub} maxLength={20} placeholder="Feliratkoztál" onChange={(e) => setDraft({ ...draft, sub: e.target.value })} /></label>
        </div>
      )}
      <p className="note">Csak emlékeztető a nézőnek: a videóban lévő gombra nem lehet kattintani.</p>
      <div className="title-actions">
        {value && <button type="button" className="btn big" onClick={() => { onRemove(); dialog.current?.close(); }}><Icon name="trash" />Törlés</button>}
        <button type="button" className="btn primary big" onClick={() => { onSave({ ...draft, text: draft.text.trim() || 'Feliratkozás', sub: draft.sub.trim() || 'Feliratkoztál' }); dialog.current?.close(); }}><Icon name="check" />{value ? 'Kész' : `Beteszem ide: ${formatTime(at)}`}</button>
      </div>
    </dialog>
  );
}
