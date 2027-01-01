import { useSyncExternalStore } from 'react';
import { cancelSearch, searchStatus, subscribeSearch } from '../faces/search';
import { formatRemaining, formatTime } from '../model/format';
import { totalDuration } from '../model/timeline';
import type { Segment } from '../model/types';
import { Icon } from './icons';

export const useSearch = () => useSyncExternalStore(subscribeSearch, searchStatus);

interface Props {
  /** Amiben még nem kerestünk. */
  missing: Segment[];
  onSearch: (segments: Segment[]) => void;
  /** Volt már keresés ebben a videóban. */
  some: boolean;
}

/** Arckeresés indítása és állapota. Ha minden meg van nézve, nem foglal helyet. */
export function FaceSearch({ missing, onSearch, some }: Props) {
  const status = useSearch();
  if (status.name === 'searching') {
    return (
      <>
        <p className="note" aria-live="polite">
          {status.ratio === 0 ? 'Előkészítem az arckeresőt…' : `Arcokat keresek: ${Math.floor(status.ratio * 100)}%${status.left !== null ? `, még ${formatRemaining(status.left)}` : ''}.`}
          {' '}Közben bezárhatod ezt az ablakot.
        </p>
        <progress max={1} value={status.ratio || undefined} aria-label="Keresés állapota" />
        <button type="button" className="choice" onClick={cancelSearch}>Mégse</button>
      </>
    );
  }
  if (missing.length === 0) return null;
  return (
    <>
      <p className="note">
        {some ? `${formatTime(totalDuration(missing.map((s, i) => ({ ...s, id: `${i}` }))), false)} hosszú részt még nem néztem át.`
          : 'Megkeresem az arcokat. A gépeden fut, a videó nem megy sehová; első alkalommal letölt hozzá 13 MB-ot.'}
      </p>
      <button type="button" className={some ? 'choice' : 'btn primary big'} onClick={() => onSearch(missing)}><Icon name="face" size={20} />{some ? 'Ezt is átnézem' : 'Arcok keresése'}</button>
      {status.name === 'failed' && <p className="error" role="alert">{status.message}</p>}
    </>
  );
}

/** Kis jelzés a fejlécben, amíg a keresés a háttérben megy. */
export function SearchPill({ onOpen }: { onOpen: () => void }) {
  const status = useSearch();
  if (status.name !== 'searching') return null;
  return (
    <button type="button" className="pill" onClick={onOpen} title="Arcokat keresek">
      <Icon name="face" size={18} />{Math.floor(status.ratio * 100)}%
      <span className="pill-bar" style={{ width: `${status.ratio * 100}%` }} />
    </button>
  );
}
