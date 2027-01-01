import { useEffect, useRef } from 'react';
import { SHORTCUTS } from '../model/keys';
import { Icon } from './icons';

/** A gyorsbillentyűk listája. */
export function KeysDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog ref={dialog} className="sheet wide" aria-labelledby="keys-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="keys-title">Gyorsbillentyűk</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <p className="note">Nem kell megtanulni őket, minden gombbal is megy. Vágás közben az S, a J és az L spórolja meg a legtöbb kattintást.</p>
      <div className="key-groups">
        {SHORTCUTS.map(({ name, keys }) => (
          <section key={name} aria-label={name}>
            <h3>{name}</h3>
            <dl>{keys.map(([key, about]) => <div key={key}><dt><kbd>{key}</kbd></dt><dd>{about}</dd></div>)}</dl>
          </section>
        ))}
      </div>
    </dialog>
  );
}
