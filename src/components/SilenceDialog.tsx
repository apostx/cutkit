import { useEffect, useMemo, useRef, useState } from 'react';
import { placeSound, speechOnly } from '../audio/pcm';
import { silencesToCut, type Range } from '../audio/silence';
import { detectSilences } from '../export/client';
import { formatTime } from '../model/format';
import { toSegments, totalDuration } from '../model/timeline';
import type { Clip, Source } from '../model/types';
import { Icon } from './icons';

interface Props {
  clips: readonly Clip[];
  sources: Map<string, Source>;
  onClose: () => void;
  onCut: (ranges: Range[]) => void;
}

const LENGTHS = [
  { seconds: 0.6, label: 'fél mp', name: 'fél másodpercnél' },
  { seconds: 1, label: '1 mp', name: '1 másodpercnél' },
  { seconds: 2, label: '2 mp', name: '2 másodpercnél' },
];

export function SilenceDialog({ clips, sources, onClose, onCut }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [silences, setSilences] = useState<Range[] | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [length, setLength] = useState(1);
  const total = totalDuration(clips);

  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => {
    const abort = new AbortController();
    detectSilences(placeSound(speechOnly(toSegments(clips))), sources, abort.signal, setProgress)
      .then((found) => setSilences(found.silences))
      .catch((problem) => { if (!abort.signal.aborted) setError((problem as Error).message); });
    return () => abort.abort();
  }, [clips, sources]);

  const cuts = useMemo(() => silencesToCut(silences ?? [], LENGTHS[length].seconds, total), [silences, length, total]);
  const saved = cuts.reduce((sum, { from, to }) => sum + to - from, 0);

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="silence-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="silence-title">Csendek kivágása</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      {error ? <p className="error" role="alert">{error}</p> : !silences ? (
        <>
          <p className="note">Meghallgatom a videót, és megkeresem a szüneteket…</p>
          <progress max={1} value={progress} aria-label="Keresés állapota" />
        </>
      ) : silences.length === 0 ? (
        <p className="note">Nem találtam szünetet. Ez akkor is előfordul, ha végig zene szól, vagy nagyon erős a háttérzaj.</p>
      ) : (
        <>
          <fieldset className="sizes">
            <legend>Milyen hosszú csendtől vágjak?</legend>
            {LENGTHS.map(({ label }, i) => (
              <button type="button" key={label} aria-pressed={i === length} onClick={() => setLength(i)}>{label}</button>
            ))}
          </fieldset>
          {cuts.length === 0 ? <p>Nincs {LENGTHS[length].name} hosszabb szünet.</p> : (
            <div className="outcome" aria-live="polite">
              <p><strong>{formatTime(total, false)}</strong><Icon name="right" size={26} /><strong>{formatTime(total - saved, false)}</strong></p>
              <p className="note">{cuts.length} szünetet veszek ki. A beszéd elején és végén marad egy kis levegő.</p>
            </div>
          )}
          <p className="note">A kivágás egy lépésben visszavonható.</p>
          <button type="button" className="btn accent big" disabled={cuts.length === 0} onClick={() => { onCut(cuts); dialog.current?.close(); }}>
            <Icon name="split" />Kivágom
          </button>
        </>
      )}
    </dialog>
  );
}
