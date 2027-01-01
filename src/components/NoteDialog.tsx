import { useEffect, useRef, useState } from 'react';
import { formatTime } from '../model/format';
import type { PlacedNote } from '../model/notes';
import { Icon } from './icons';

interface Props {
  /** Meglévő jegyzet, vagy null, ha új. */
  value: PlacedNote | null;
  at: number;
  /** Az összes többi, hogy egy helyről végig lehessen menni rajtuk. */
  others: readonly PlacedNote[];
  onSave: (text: string) => void;
  onRemove: () => void;
  onGo: (time: number) => void;
  onClose: () => void;
}

export function NoteDialog({ value, at, others, onSave, onRemove, onGo, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState(value?.note.text ?? '');
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="note-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="note-title">{value ? 'Jegyzet' : 'Új jegyzet'}</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <form className="title-form" onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        onSave(text.trim());
        dialog.current?.close();
      }}>
        <label className="field">
          <span>Mit kell itt még megcsinálni?</span>
          <input type="text" value={text} maxLength={120} autoFocus placeholder="Például: ide kell még egy kép" onChange={(e) => setText(e.target.value)} />
        </label>
        <p className="note">Csak te látod, a kész videóba nem kerül bele.</p>
        <div className="title-actions">
          {value && <button type="button" className="btn big" onClick={() => { onRemove(); dialog.current?.close(); }}><Icon name="check" />Megvan, törlöm</button>}
          <button type="submit" className="btn primary big" disabled={!text.trim() || text.trim() === value?.note.text}>{value ? 'Módosítom' : `Felírom ide: ${formatTime(at)}`}</button>
        </div>
      </form>
      {others.length > 0 && (
        <section aria-labelledby="notes-title">
          <h3 id="notes-title">A többi jegyzet</h3>
          <ul className="note-list">
            {others.map(({ at: time, note }) => (
              <li key={note.id}><button type="button" onClick={() => { onGo(time); dialog.current?.close(); }}><strong>{formatTime(time)}</strong><span>{note.text}</span></button></li>
            ))}
          </ul>
        </section>
      )}
    </dialog>
  );
}
