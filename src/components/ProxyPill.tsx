import { useSyncExternalStore } from 'react';
import { proxyStatus, subscribeProxy } from '../media/proxy';
import { Icon } from './icons';

export const useProxy = () => useSyncExternalStore(subscribeProxy, proxyStatus);

/** Kis jelzés a fejlécben, amíg a másolat a háttérben készül. */
export function ProxyPill({ onOpen }: { onOpen: () => void }) {
  const status = useProxy();
  if (status.name !== 'making') return null;
  return (
    <button type="button" className="pill" onClick={onOpen} title="Könnyű előnézet készítése">
      <Icon name="proxy" size={18} />{Math.floor(status.ratio * 100)}%
      <span className="pill-bar" style={{ width: `${status.ratio * 100}%` }} />
    </button>
  );
}
