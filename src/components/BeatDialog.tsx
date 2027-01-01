import { useEffect, useMemo, useRef, useState } from 'react';
import { findBeats } from '../export/client';
import { cutToBeats, songBeats } from '../model/beat';
import { formatTime } from '../model/format';
import { totalDuration } from '../model/timeline';
import type { Clip, Music, Source } from '../model/types';
import { Icon } from './icons';

interface Props {
  clips: readonly Clip[];
  sources: Map<string, Source>;
  music: Music;
  onCut: (clips: Clip[]) => void;
  onClose: () => void;
}

const EVERY = [[null, 'Csak igazít'], [2, '2 ütem'], [4, '4 ütem'], [8, '8 ütem']] as const;

/** A darabok hosszát úgy állítja, hogy minden vágás a háttérzene ütemére essen. */
export function BeatDialog({ clips, sources, music, onCut, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [beats, setBeats] = useState<number[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [every, setEvery] = useState<number | null>(null);
  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => {
    const abort = new AbortController();
    findBeats(music.file, abort.signal).then(setBeats).catch((problem) => { if (!abort.signal.aborted) setError((problem as Error).message); });
    return () => abort.abort();
  }, [music.file]);
  const before = totalDuration(clips);
  const next = useMemo(() => (beats?.length ? cutToBeats(clips, songBeats(beats, music, before * 3 + 60), sources, every) : null), [beats, clips, sources, music, every, before]);

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="beat-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="beat-title">Vágás a zene ütemére</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      {error ? <p className="error" role="alert">{error}</p> : !beats ? (
        <>
          <p className="note">Meghallgatom a zenét, és megkeresem az ütemeit…</p>
          <progress aria-label="Keresés állapota" />
        </>
      ) : !next ? <p className="note">Ebben a zenében nem találtam egyenletes ütemet. Ritmusosabb számmal próbáld.</p> : (
        <>
          <fieldset className="sizes">
            <legend>Ennyi ütemenként váltson a kép</legend>
            {EVERY.map(([n, label]) => <button type="button" key={label} aria-pressed={n === every} onClick={() => setEvery(n)}>{label}</button>)}
          </fieldset>
          <div className="outcome" aria-live="polite">
            <p><strong>{formatTime(before)}</strong><Icon name="right" size={26} /><strong>{formatTime(totalDuration(next))}</strong></p>
          </div>
          <p className="note">A darabok végét hosszabbítom vagy rövidítem, ezért zenés összeállításhoz való. Ahol beszélsz, ott levághat a mondat végéből. Egy lépésben visszavonható.</p>
          <button type="button" className="btn accent big" onClick={() => { onCut(next); dialog.current?.close(); }}><Icon name="beat" />Ütemre vágom</button>
        </>
      )}
    </dialog>
  );
}
