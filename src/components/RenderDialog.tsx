import { useEffect, useRef, useState, type ReactNode } from 'react';
import { formatRemaining } from '../model/format';
import { Icon } from './icons';
import { Trouble } from './Trouble';

interface Props {
  title: string;
  note: string;
  action: string;
  /** Beállítások, amíg el nem indul. */
  children?: ReactNode;
  disabled?: boolean;
  /** Elvégzi a munkát; a megszakítás után visszadobott hiba nem jelenik meg. */
  run: (signal: AbortSignal, onProgress: (ratio: number) => void) => Promise<void>;
  onClose: () => void;
}

/** Egy darab átalakítása, ami eltart egy ideig: rövid magyarázat, indítás, haladás, mégse. */
export function RenderDialog({ title, note, action, children, disabled, run, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<{ ratio: number; startedAt: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => {
    dialog.current?.showModal();
    return () => running.current?.abort();
  }, []);

  const start = async () => {
    const abort = new AbortController();
    running.current = abort;
    const startedAt = performance.now();
    setError(null);
    setState({ ratio: 0, startedAt });
    try {
      await run(abort.signal, (ratio) => { if (!abort.signal.aborted) setState({ ratio, startedAt }); });
      dialog.current?.close();
    } catch (problem) {
      if (abort.signal.aborted) return;
      setError((problem as Error).message);
      setState(null);
    }
  };
  const spent = state ? (performance.now() - state.startedAt) / 1000 : 0;

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="render-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="render-title">{title}</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      {state ? (
        <>
          <p className="note" aria-live="polite">Készül: {Math.floor(state.ratio * 100)}%{state.ratio > 0.05 && spent > 2 && `, még ${formatRemaining((spent / state.ratio) * (1 - state.ratio))}`}.</p>
          <progress max={1} value={state.ratio} aria-label="Átalakítás állapota" />
          <button type="button" className="choice" onClick={() => dialog.current?.close()}>Mégse</button>
        </>
      ) : (
        <>
          <p className="note">{note}</p>
          {children}
          {error && <Trouble text={error} />}
          <button type="button" className="btn accent big" disabled={disabled} onClick={start}>{action}</button>
        </>
      )}
    </dialog>
  );
}
