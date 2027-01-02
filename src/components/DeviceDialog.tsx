import { useEffect, useRef, useState } from 'react';
import { noteProblem } from '../log';
import { testAbilities, type Ability, type Level } from '../media/ability';
import { Icon, type IconName } from './icons';

const SIGNS: Record<Level, [IconName, string]> = { good: ['check', 'Megy'], part: ['partly', 'Részben'], bad: ['close', 'Nem megy'] };

/** Mit tud ez a telefon vagy gép, és mi nem fog menni rajta. */
export function DeviceDialog({ onReport, onClose }: { onReport: () => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [found, setFound] = useState<Ability[]>([]);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
    const abort = new AbortController();
    testAbilities((list) => { if (!abort.signal.aborted) setFound(list); }, abort.signal).catch((error) => {
      if (!abort.signal.aborted) noteProblem('eszközpróba', error);
    }).finally(() => { if (!abort.signal.aborted) setReady(true); });
    return () => abort.abort();
  }, []);
  const worst = found.some(({ level }) => level === 'bad') ? 'Van, ami ezen az eszközön nem megy.' : found.some(({ level }) => level === 'part') ? 'A vágáshoz minden megvan, néhány megkötéssel.' : 'Ezen az eszközön minden megy.';

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="device-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="device-title">Eszközpróba</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <p className="note" role="status">{ready ? worst : 'Kipróbálom, mit tud ez az eszköz…'}</p>
      <ul className="abilities">
        {found.map(({ id, name, level, about }) => (
          <li key={id} data-level={level}>
            <span className="ability-sign"><Icon name={SIGNS[level][0]} size={20} /></span>
            <span><strong>{name}<em>{SIGNS[level][1]}</em></strong><span>{about}</span></span>
          </li>
        ))}
      </ul>
      <p className="note">Valami mégsem úgy működik? <button type="button" className="link" onClick={onReport}>Hibajelentés készítése</button></p>
    </dialog>
  );
}
