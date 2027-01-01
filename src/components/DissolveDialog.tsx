import { useEffect, useRef, useState } from 'react';
import { DISSOLVE_LENGTHS } from '../model/dissolves';
import type { Dissolve } from '../model/types';
import { Icon } from './icons';

interface Props {
  /** A két szomszédos darab, ahogy az idősávon szerepelnek. */
  between: [string, string];
  /** Több vágás is van-e, amire egyszerre alkalmazható. */
  many: boolean;
  value: Dissolve | null;
  onSave: (dissolve: Dissolve | null, everywhere: boolean) => void;
  onClose: () => void;
}

const KINDS: [Dissolve['kind'], string][] = [['cross', 'Egymásba úszik'], ['black', 'Feketén át'], ['slide', 'Oldalra csúszik'], ['zoom', 'Közelítve'], ['whip', 'Gyors elrántás']];

export function DissolveDialog({ between: [a, b], many, value, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<Dissolve>(value ?? { kind: 'cross', length: 0.5 });
  const [everywhere, setEverywhere] = useState(false);
  useEffect(() => dialog.current?.showModal(), []);
  const done = (dissolve: Dissolve | null) => {
    onSave(dissolve, everywhere);
    dialog.current?.close();
  };
  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="dissolve-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="dissolve-title">Átmenet</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <p className="between"><strong>{a}</strong><Icon name="right" size={20} /><strong>{b}</strong></p>
      <fieldset className="sizes corners">
        <legend>Hogyan</legend>
        {KINDS.map(([kind, label]) => <button type="button" key={kind} aria-pressed={draft.kind === kind} onClick={() => setDraft({ ...draft, kind })}>{label}</button>)}
      </fieldset>
      <fieldset className="sizes">
        <legend>Milyen hosszan</legend>
        {DISSOLVE_LENGTHS.map((length) => (
          <button type="button" key={length} aria-pressed={draft.length === length} onClick={() => setDraft({ ...draft, length })}>{length.toLocaleString('hu')} mp</button>
        ))}
      </fieldset>
      {many && (
        <label className="check">
          <input type="checkbox" checked={everywhere} onChange={(e) => setEverywhere(e.target.checked)} />
          <span><strong>Minden vágásnál</strong><span>Az összes darab közé egyszerre.</span></span>
        </label>
      )}
      <p className="note">A videó hossza nem változik, és a hang is lágyan vált.</p>
      <div className="title-actions">
        {value && <button type="button" className="btn big" onClick={() => done(null)}><Icon name="trash" />Törlés</button>}
        <button type="button" className="btn primary big" onClick={() => done(draft)}><Icon name="check" />Kész</button>
      </div>
    </dialog>
  );
}
