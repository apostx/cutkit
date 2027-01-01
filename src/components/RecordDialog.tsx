import { useEffect, useRef, useState } from 'react';
import { startRecording, type Recorded, type Recording } from '../capture/record';
import { formatTime } from '../model/format';
import { Icon } from './icons';

interface Props {
  onDone: (recorded: Recorded) => void;
  onClose: () => void;
}

/** Képernyőfelvétel, közben a kamera és a mikrofon is. */
export function RecordDialog({ onDone, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [camera, setCamera] = useState(true);
  const [microphone, setMicrophone] = useState(true);
  const [state, setState] = useState<'ready' | 'asking' | 'recording' | 'saving'>('ready');
  const [seconds, setSeconds] = useState(0);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const recording = useRef<Recording | null>(null);
  useEffect(() => {
    dialog.current?.showModal();
    return () => recording.current?.cancel();
  }, []);

  useEffect(() => {
    if (state !== 'recording') return;
    const startedAt = performance.now();
    const timer = setInterval(() => setSeconds((performance.now() - startedAt) / 1000), 250);
    return () => clearInterval(timer);
  }, [state]);
  useEffect(() => {
    if (state !== 'recording' && state !== 'saving') return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [state]);

  const stop = async () => {
    const current = recording.current;
    if (!current) return;
    recording.current = null;
    setState('saving');
    setProgress(0);
    try {
      onDone(await current.stop(setProgress));
      dialog.current?.close();
    } catch (problem) {
      setError((problem as Error).message);
      setState('ready');
    }
  };
  const start = async () => {
    setError(null);
    setSeconds(0);
    setState('asking');
    try {
      recording.current = await startRecording({ camera, microphone }, () => void stop());
      setState('recording');
    } catch (problem) {
      if ((problem as Error).name !== 'AbortError') setError((problem as Error).message);
      setState('ready');
    }
  };

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="record-title" onClose={onClose} onCancel={(e) => { if (state === 'recording' || state === 'saving') e.preventDefault(); }}>
      <div className="sheet-head">
        <h2 id="record-title">Képernyőfelvétel</h2>
        {(state === 'ready' || state === 'asking') && <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {state === 'recording' ? (
        <>
          <p className="recording" role="status"><i aria-hidden="true" />Felvétel: {formatTime(seconds, false)}</p>
          {recording.current?.view && <video className="self" muted autoPlay playsInline aria-label="A kamera képe" ref={(el) => { if (el && el.srcObject !== recording.current?.view) el.srcObject = recording.current?.view ?? null; }} />}
          <p className="note">Válts át arra, amit mutatni szeretnél. Ha kész vagy, gyere vissza ide. Ezt a lapot közben ne zárd be.</p>
          <button type="button" className="btn accent big" onClick={() => void stop()}>Kész, állj</button>
        </>
      ) : state === 'saving' ? (
        <>
          <p className="note">Előkészítem a vágáshoz…</p>
          <progress max={1} value={progress} aria-label="Előkészítés állapota" />
        </>
      ) : (
        <>
          <p className="note">A böngésző megkérdezi, mit vegyen fel: egy lapot, egy ablakot vagy az egész képernyőt. Ha a gép hangja is kell, ott kapcsold be.</p>
          <label className="check">
            <input type="checkbox" checked={microphone} onChange={(e) => setMicrophone(e.target.checked)} />
            <span><strong>Mikrofon</strong><span>Közben beszélhetsz.</span></span>
          </label>
          <label className="check">
            <input type="checkbox" checked={camera} onChange={(e) => setCamera(e.target.checked)} />
            <span><strong>Kamera a sarokban</strong><span>Külön készül, ezért utólag áttehető másik sarokba, vagy ki is vehető.</span></span>
          </label>
          <button type="button" className="btn accent big" disabled={state === 'asking'} onClick={() => void start()}><Icon name="screen" />{state === 'asking' ? 'Válaszd ki, mit vegyek fel…' : 'Felvétel indítása'}</button>
        </>
      )}
    </dialog>
  );
}
