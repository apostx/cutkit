import { useEffect, useMemo, useRef, useState } from 'react';
import { formatTime } from '../model/format';
import type { Note } from '../model/notes';
import { parseOpinions, toNotes, type Review } from '../model/review';
import { totalDuration } from '../model/timeline';
import type { Clip } from '../model/types';
import { Icon } from './icons';

interface Props {
  clips: readonly Clip[];
  /** A legutóbbi nézőpéldány, ha volt. */
  review: Review | null;
  onSave: (notes: Note[], gone: number) => void;
  onClose: () => void;
}

const WHEN = new Intl.DateTimeFormat('hu', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Mások időkódos megjegyzései: bemásolva jegyzet lesz belőlük az idősávon. */
export function OpinionsDialog({ clips, review, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState('');
  /** Az idők a nézőpéldányhoz vagy a mostani vágáshoz tartoznak. */
  const [then, setThen] = useState(review !== null);
  useEffect(() => dialog.current?.showModal(), []);
  const seen = then && review ? review.clips : clips;
  const { found, loose } = useMemo(() => parseOpinions(text), [text]);
  const { notes, gone } = useMemo(() => toNotes(found, seen, clips, totalDuration(seen)), [found, seen, clips]);

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="opinions-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="opinions-title">Vélemények behozása</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <p className="note">Másold be, amit a videódról írtak. Ahol idő is van, abból jegyzet lesz az idősávon, a megfelelő helyen.{!review && ' Ha előbb nézőpéldányt küldesz (Mentés, Videó), azon látszik az idő, így könnyű hivatkozni rá.'}</p>
      <label className="field">
        <span>A megjegyzések</span>
        <textarea rows={7} value={text} maxLength={20_000} placeholder={'0:42 itt halk a hang\n1:23 ez a rész hosszú'} onChange={(e) => setText(e.target.value)} />
      </label>
      {review && (
        <fieldset className="sizes">
          <legend>Melyik változat idejét írták?</legend>
          <button type="button" aria-pressed={then} onClick={() => setThen(true)}>A nézőpéldányét<small>{WHEN.format(review.at)}</small></button>
          <button type="button" aria-pressed={!then} onClick={() => setThen(false)}>A mostaniét</button>
        </fieldset>
      )}
      {found.length > 0 && (
        <ul className="note-list" aria-label="Ezeket találtam">
          {found.map(({ time, text: words }, i) => <li key={i}><div><strong>{formatTime(time, false)}</strong><span>{words}</span></div></li>)}
        </ul>
      )}
      {loose.length > 0 && <p className="note">{loose.length} sorhoz nincs idő, ezek kimaradnak: „{loose[0].slice(0, 60)}”{loose.length > 1 && '…'}</p>}
      {gone > 0 && <p className="note">{gone} megjegyzés olyan részhez szól, ami már nincs a videóban; ezek is kimaradnak.</p>}
      <div className="sheet-foot">
        <button type="button" className="btn primary big" disabled={notes.length === 0} onClick={() => { onSave(notes, gone); dialog.current?.close(); }}><Icon name="note" />{notes.length > 0 ? `${notes.length} jegyzet az idősávra` : 'Jegyzetek az idősávra'}</button>
      </div>
    </dialog>
  );
}
