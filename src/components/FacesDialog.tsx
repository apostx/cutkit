import { useEffect, useMemo, useRef, useState } from 'react';
import { toSearch } from '../faces/search';
import { coverFaces, peopleIn, type FaceMap, type HideFaces } from '../model/faces';
import { formatTime } from '../model/format';
import { toSegments } from '../model/timeline';
import type { Clip, Segment, Source } from '../model/types';
import { FaceSearch, useSearch } from './FaceSearch';
import { Icon } from './icons';
import { MiniPlayer } from './MiniPlayer';

interface Props {
  clips: readonly Clip[];
  sources: Map<string, Source>;
  time: number;
  faces: FaceMap;
  value: HideFaces | null;
  /** Vannak képre tett bevágások, amikben nem keresünk. */
  inserts: boolean;
  onSearch: (segments: Segment[]) => void;
  onSave: (value: HideFaces) => void;
  onRemove: () => void;
  onManual: () => void;
  onClose: () => void;
}

/** A Kitakarás két módja között váltó fülek. */
export function CoverKinds({ faces, onChange }: { faces: boolean; onChange: () => void }) {
  return (
    <div className="tabs" role="tablist" aria-label="Mit takarjak ki?">
      <button type="button" role="tab" aria-selected={faces} onClick={faces ? undefined : onChange}>Arcok</button>
      <button type="button" role="tab" aria-selected={!faces} onClick={faces ? onChange : undefined}>Más, kézzel</button>
    </div>
  );
}

/** Arcok kitakarása magától. Alapból mindenkit takar, és meg lehet jelölni, kit nem kell. */
export function FacesDialog({ clips, sources, time, faces, value, inserts, onSearch, onSave, onRemove, onManual, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [now, setNow] = useState(time);
  const [draft, setDraft] = useState<HideFaces>(value ?? { fill: 'blur', keep: [] });
  const searching = useSearch().name === 'searching';
  useEffect(() => dialog.current?.showModal(), []);

  const missing = useMemo(() => toSearch(toSegments(clips), faces), [clips, faces]);
  const people = useMemo(() => peopleIn(faces, clips), [faces, clips]);
  const covers = useMemo(() => coverFaces(faces, clips, draft, (id) => sources.get(id)!.width / sources.get(id)!.height), [faces, clips, draft, sources]);
  const hidden = people.filter(({ id }) => !draft.keep.includes(id)).length;
  const toggle = (id: string) => setDraft({ ...draft, keep: draft.keep.includes(id) ? draft.keep.filter((k) => k !== id) : [...draft.keep, id] });

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="faces-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="faces-title">Kitakarás</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <CoverKinds faces onChange={onManual} />
      {people.length > 0 && (
        <>
          <MiniPlayer raw clips={clips} sources={sources} time={now} covers={covers} onTime={setNow} />
          <fieldset className="people">
            <legend>Kit takarjak ki?</legend>
            {people.map(({ id, picture, seconds }, i) => {
              const on = !draft.keep.includes(id);
              return (
                <button type="button" key={id} aria-pressed={on} aria-label={`${i + 1}. arc, ${formatTime(seconds, false)}, ${on ? 'kitakarva' : 'látszik'}`} onClick={() => toggle(id)}>
                  <img src={picture} alt="" />
                  <span>{on && <Icon name="cover" size={15} />}{on ? 'Kitakarva' : 'Látszik'}</span>
                </button>
              );
            })}
          </fieldset>
          {people.length > 2 && (
            <button type="button" className="choice" onClick={() => setDraft({ ...draft, keep: hidden === 0 ? [] : people.map(({ id }) => id) })}>{hidden === 0 ? 'Mindenkit kitakarok' : 'Senkit ne takarj ki'}</button>
          )}
          <fieldset className="sizes">
            <legend>Hogyan</legend>
            {([['blur', 'Elmosva'], ['black', 'Feketén']] as const).map(([id, label]) => <button type="button" key={id} aria-pressed={draft.fill === id} onClick={() => setDraft({ ...draft, fill: id })}>{label}</button>)}
          </fieldset>
        </>
      )}
      {people.length === 0 && missing.length === 0 && !searching && <p className="note">Nem találtam arcot a videóban. Ha mégis van rajta valaki, a „Más, kézzel” fülön kitakarhatod.</p>}
      <FaceSearch missing={missing} onSearch={onSearch} some={faces.seen.length > 0} />
      {people.length > 0 && (
        <p className="note">
          Mentés előtt játszd végig. Oldalról, félig takarva vagy nagyon kicsiben kimaradhat egy arc; azt a „Más, kézzel” fülön pótolhatod.
          {inserts && ' A képre tett bevágásokban nem keresek arcot.'}
        </p>
      )}
      {(value || people.length > 0) && (
        <div className="title-actions">
          {value && <button type="button" className="btn big" onClick={() => { onRemove(); dialog.current?.close(); }}><Icon name="trash" />Törlés</button>}
          <button type="button" className="btn primary big" disabled={people.length === 0 || (hidden === 0 && !value)} onClick={() => { onSave(draft); dialog.current?.close(); }}><Icon name="check" />Kész</button>
        </div>
      )}
    </dialog>
  );
}
