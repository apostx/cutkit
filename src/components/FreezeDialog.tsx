import { useEffect, useRef, useState } from 'react';
import { formatTime } from '../model/format';
import { FREEZE_LENGTHS, clipLength } from '../model/timeline';
import type { Clip } from '../model/types';
import { Icon } from './icons';

interface Props {
  /** Ha a lejátszófejnél már álló kép van, annak a hosszát állítja; különben itt készül új. */
  clip: Clip | null;
  time: number;
  onFreeze: (length: number) => void;
  onRemove: () => void;
  onClose: () => void;
}

export function FreezeDialog({ clip, time, onFreeze, onRemove, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const before = clip ? Math.round(clipLength(clip)) : null;
  const [length, setLength] = useState(before ?? 2);
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="freeze-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="freeze-title">Kimerevített kép</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <p className="note">{clip ? 'Meddig álljon a kép?' : `A kép ${formatTime(time)}-nál megáll, aztán a videó onnan folytatódik. Jó alkalom egy címnek vagy egy narrációnak.`}</p>
      <fieldset className="sizes">
        <legend>Hossz</legend>
        {FREEZE_LENGTHS.map((s) => <button type="button" key={s} aria-pressed={s === length} onClick={() => setLength(s)}>{s} mp</button>)}
      </fieldset>
      <div className="title-actions">
        {clip && <button type="button" className="btn big" onClick={() => { onRemove(); dialog.current?.close(); }}><Icon name="trash" />Törlés</button>}
        <button type="button" className="btn primary big" disabled={length === before} onClick={() => { onFreeze(length); dialog.current?.close(); }}><Icon name="freeze" />{clip ? 'Beállítom' : 'Kimerevítem'}</button>
      </div>
    </dialog>
  );
}
