import { useEffect, useMemo, useRef, useState } from 'react';
import { detectScenes, type SceneCut } from '../export/client';
import { formatTime } from '../model/format';
import { toSegments } from '../model/timeline';
import { sceneTimes } from '../model/scenes';
import type { Clip, Source } from '../model/types';
import { Icon } from './icons';

interface Props {
  clips: readonly Clip[];
  sources: Map<string, Source>;
  /** Ezeknél az időpontoknál vágja ketté az idősávot. */
  onSplit: (times: number[]) => void;
  onClose: () => void;
}

const LENGTHS = [[0.5, 'fél mp'], [1, '1 mp'], [3, '3 mp'], [10, '10 mp']] as const;

/** Hosszú, több felvételből álló anyag feldarabolása ott, ahol a kép vált. */
export function ScenesDialog({ clips, sources, onSplit, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [cuts, setCuts] = useState<SceneCut[] | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [shortest, setShortest] = useState(1);
  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => {
    const abort = new AbortController();
    detectScenes(toSegments(clips), sources, abort.signal, setProgress).then(setCuts)
      .catch((problem) => { if (!abort.signal.aborted) setError((problem as Error).message); });
    return () => abort.abort();
  }, [clips, sources]);
  const times = useMemo(() => sceneTimes(cuts ?? [], clips, shortest), [cuts, clips, shortest]);

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="scenes-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="scenes-title">Jelenetekre darabolás</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      {error ? <p className="error" role="alert">{error}</p> : !cuts ? (
        <>
          <p className="note">Végignézem a videót, és megkeresem, hol vált a kép. Hosszú, 4K-s videónál ez eltarthat…</p>
          <progress max={1} value={progress} aria-label="Keresés állapota" />
        </>
      ) : cuts.length === 0 ? <p className="note">Nem találtam képváltást: ez egyetlen folyamatos felvétel. A lassú átúszást nem ismerem fel.</p> : (
        <>
          <fieldset className="sizes">
            <legend>Ennél rövidebb darab ne legyen</legend>
            {LENGTHS.map(([seconds, label]) => <button type="button" key={seconds} aria-pressed={seconds === shortest} onClick={() => setShortest(seconds)}>{label}</button>)}
          </fieldset>
          <p aria-live="polite">{times.length === 0 ? 'Ezzel a beállítással nem lenne új vágás.' : <><strong>{times.length} új vágás</strong> lesz: {times.slice(0, 6).map((t) => formatTime(t, false)).join(', ')}{times.length > 6 ? '…' : ''}.</>}</p>
          <p className="note">Semmi sem törlődik, csak darabokra válik. Utána a nem kellő darabokra állva nyomd meg a Törlést.</p>
          <button type="button" className="btn accent big" disabled={times.length === 0} onClick={() => { onSplit(times); dialog.current?.close(); }}><Icon name="split" />Feldarabolom</button>
        </>
      )}
    </dialog>
  );
}
