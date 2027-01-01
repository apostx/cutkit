import { useEffect, useRef } from 'react';
import { cancelProxies, proxyBytes } from '../media/proxy';
import { formatBytes, formatRemaining, formatTime } from '../model/format';
import type { Source } from '../model/types';
import { Icon } from './icons';
import { useProxy } from './ProxyPill';

interface Props {
  /** Aminek még nincs másolata, de érdemes volna. */
  wanting: Source[];
  ready: number;
  onMake: () => void;
  onRemove: () => void;
  onClose: () => void;
}

/** Könnyű előnézet: kisebb másolat a nagy felvételekről, hogy vágás közben ne akadjon. */
export function ProxyDialog({ wanting, ready, onMake, onRemove, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const status = useProxy();
  useEffect(() => dialog.current?.showModal(), []);
  const length = wanting.reduce((sum, s) => sum + s.duration, 0);
  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="proxy-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="proxy-title">Könnyű előnézet</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <p className="note">Ha a nagy felbontású videó vágás közben akadozik, kisebb másolat készül róla, és a lejátszó azt mutatja. A kész videó mindig az eredetiből készül, teljes minőségben.</p>
      {status.name === 'making' ? (
        <>
          <p className="note" aria-live="polite">Készül: {Math.floor(status.ratio * 100)}%{status.left !== null && `, még ${formatRemaining(status.left)}`}. Közben bezárhatod ezt az ablakot, és dolgozhatsz tovább.</p>
          <progress max={1} value={status.ratio} aria-label="Az előnézet állapota" />
          <button type="button" className="choice" onClick={cancelProxies}>Mégse</button>
        </>
      ) : wanting.length > 0 && (
        <>
          <ul className="plain-list">{wanting.map((s) => <li key={s.id}><strong>{s.name}</strong> {s.width}×{s.height}, {formatTime(s.duration, false)}</li>)}</ul>
          <p className="note">Kb. {formatBytes(proxyBytes(wanting))} helyet foglal a böngésző tárában.{length > 600 && ' Hosszú felvételnél az elkészítése sokáig tarthat, akár annyi ideig, mint maga a videó.'}</p>
          <button type="button" className="btn primary big" onClick={onMake}>Elkészítem</button>
        </>
      )}
      {status.name === 'failed' && <p className="error" role="alert">{status.message}</p>}
      {ready > 0 && (
        <p className="note">{ready === 1 ? 'Egy felvételnek' : `${ready} felvételnek`} már van könnyű előnézete, a lejátszó azt használja.{' '}
          <button type="button" className="link" disabled={status.name === 'making'} onClick={onRemove}>Törlöm, legyen újra az eredeti</button></p>
      )}
    </dialog>
  );
}
