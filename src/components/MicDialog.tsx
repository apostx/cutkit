import { useEffect, useRef, useState } from 'react';
import { alignSound } from '../export/client';
import type { Dub } from '../model/sounds';
import type { Source } from '../model/types';
import { Icon } from './icons';

interface Props {
  /** A felvétel, amihez a külön mikrofon tartozik. */
  source: Source;
  value: Dub | null;
  onRead: (file: File) => Promise<Source>;
  onSave: (dub: Dub, media: Source | null) => void;
  onRemove: () => void;
  onClose: () => void;
}

const SURE = 1.3;
const STEP = 0.01;

export function MicDialog({ source, value, onRead, onSave, onRemove, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const running = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [media, setMedia] = useState<Source | null>(null);
  const [base, setBase] = useState(value?.offset ?? 0);
  /** Kézi finomítás 10 ezredmásodperces lépésekben; a pozitív előbbre hozza a hangot. */
  const [nudge, setNudge] = useState(0);
  useEffect(() => {
    dialog.current?.showModal();
    return () => running.current?.abort();
  }, []);

  const pick = async (file: File) => {
    const abort = new AbortController();
    running.current = abort;
    setError(null);
    setMedia(null);
    setProgress(0);
    try {
      const external = await onRead(file);
      if (!external.sound && !external.hasAudio) throw new Error('Ebben a fájlban nincs hang.');
      const found = await alignSound(source.file, file, abort.signal, setProgress);
      if (found.sure < SURE) throw new Error('Nem találtam egyezést a két hang között. Biztosan ugyanakkor készültek? Segít, ha a felvétel elején tapsolsz egyet.');
      setBase(found.offset);
      setNudge(0);
      setMedia(external);
    } catch (problem) {
      if (!abort.signal.aborted) setError((problem as Error).message);
    } finally {
      setProgress(null);
    }
  };

  const ready = media !== null || value !== null;
  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="mic-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="mic-title">Külön mikrofon</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <input ref={input} type="file" accept="audio/*,video/*,.mp3,.m4a,.wav,.ogg,.flac" hidden data-testid="mic-input" onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) void pick(file);
      }} />
      {error && <p className="error" role="alert">{error}</p>}
      {progress !== null ? (
        <>
          <p className="note">Összehasonlítom a két hangot…</p>
          <progress max={1} value={progress} aria-label="Igazítás állapota" />
        </>
      ) : ready ? (
        <>
          <p>{media && 'A két hang összeillik. '}Mostantól a külön felvett hang szól a videó hangja helyett (<strong>{source.name}</strong>).</p>
          <p className="note">Ha mégis hallasz vagy látsz egy hajszálnyi csúszást, itt igazíthatsz rajta.</p>
          <div className="nudge">
            <button type="button" className="choice" onClick={() => setNudge(nudge + 1)}>Hang előbb</button>
            <strong>{nudge === 0 ? 'Igazítva' : `${Math.abs(nudge) * 10} ezredmp`}</strong>
            <button type="button" className="choice" onClick={() => setNudge(nudge - 1)}>Hang később</button>
          </div>
          <div className="title-actions">
            {value && <button type="button" className="btn big" onClick={() => { onRemove(); dialog.current?.close(); }}><Icon name="trash" />Eredeti hang</button>}
            <button type="button" className="btn primary big" onClick={() => { onSave({ mediaId: media?.id ?? value!.mediaId, offset: base + nudge * STEP }, media); dialog.current?.close(); }}><Icon name="check" />Kész</button>
          </div>
        </>
      ) : (
        <>
          <p className="note">Ha a hangot telefonnal vagy diktafonnal külön vetted fel, hozd be, és magától a videóhoz igazítom. A két felvételnek egyszerre kellett készülnie.</p>
          <button type="button" className="btn primary big" onClick={() => input.current?.click()}><Icon name="mic" />Hangfájl kiválasztása</button>
        </>
      )}
    </dialog>
  );
}
