import { useEffect, useRef, useState } from 'react';
import { BRIDGE_LENGTHS, type Bridge } from '../model/bridges';
import { Icon } from './icons';

interface Props {
  /** A két szomszédos darab, ahogy az idősávon szerepelnek. */
  between: [string, string];
  /** Mennyi fér el. */
  room: { lead: number; tail: number };
  value: { kind: Bridge['kind']; length: number } | null;
  onSave: (kind: Bridge['kind'] | null, length: number) => void;
  onClose: () => void;
}

/** A hang nem ott vált, ahol a kép: a beszélgetések és a vágóképek ettől lesznek simák. */
export function BridgeDialog({ between: [a, b], room, value, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState<Bridge['kind']>(value?.kind ?? (room.lead >= 0.3 || room.tail < 0.3 ? 'lead' : 'tail'));
  const [wanted, setWanted] = useState(value?.length ?? 0.5);
  useEffect(() => dialog.current?.showModal(), []);
  const most = room[kind];
  const length = Math.min(wanted, Math.max(0, ...BRIDGE_LENGTHS.filter((l) => l <= most + 1e-6)));
  const done = (next: Bridge['kind'] | null) => {
    onSave(next, length);
    dialog.current?.close();
  };
  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="bridge-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="bridge-title">Átnyúló hang</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <p className="between"><strong>{a}</strong><Icon name="right" size={20} /><strong>{b}</strong></p>
      <fieldset className="sizes">
        <legend>Mi szóljon a váltásnál</legend>
        <button type="button" aria-pressed={kind === 'lead'} onClick={() => setKind('lead')}>A következő, már előbb</button>
        <button type="button" aria-pressed={kind === 'tail'} onClick={() => setKind('tail')}>Az előző, még tovább</button>
      </fieldset>
      <fieldset className="sizes">
        <legend>Mennyivel</legend>
        {BRIDGE_LENGTHS.map((l) => <button type="button" key={l} aria-pressed={length === l} disabled={l > most + 1e-6} onClick={() => setWanted(l)}>{l.toLocaleString('hu')} mp</button>)}
      </fieldset>
      <p className="note">
        {length === 0 ? (kind === 'lead'
          ? 'Itt nem megy: a következő darab néma, vagy a felvétele legelejéről indul. Vágj le az elejéből legalább annyit, amennyivel előbb szóljon.'
          : 'Itt nem megy: az előző darab néma, vagy a felvétele legvégéig tart. Vágj le a végéből legalább annyit, amennyivel tovább szóljon.')
          : kind === 'lead' ? 'A kép még az előző jelenet, de már a következő hangja szól. Az előző vége ennyi időre elhallgat, ezért olyan vágáshoz való, ahol ott már nem beszélnek.'
            : 'A kép már a következő jelenet, de még az előző hangja szól, például mert a mondat vége átlóg. A következő eleje ennyi időre elhallgat.'}
      </p>
      <div className="title-actions">
        {value && <button type="button" className="btn big" onClick={() => done(null)}><Icon name="trash" />Törlés</button>}
        <button type="button" className="btn primary big" disabled={length === 0} onClick={() => done(kind)}><Icon name="check" />Kész</button>
      </div>
    </dialog>
  );
}
