import type { useFollow } from './useFollow';
import { Icon } from './icons';

interface Props {
  state: ReturnType<typeof useFollow>;
  /** Csak akkor indítható, ha van honnan. */
  ready: boolean;
  onStart: () => void;
}

/** „Kövesse magától” gomb, közben állapotjelzővel és leállítással. */
export function FollowBar({ state: { progress, error, stop }, ready, onStart }: Props) {
  if (progress !== null) {
    return (
      <div className="follow">
        <progress max={1} value={progress} aria-label="Követés állapota" />
        <button type="button" className="choice" onClick={stop}>Leállítom</button>
      </div>
    );
  }
  return (
    <>
      {ready && <button type="button" className="choice" onClick={onStart}><Icon name="target" size={18} />Innen kövesse magától</button>}
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}
