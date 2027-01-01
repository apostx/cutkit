import { useSyncExternalStore, type ReactNode } from 'react';
import { formatBytes, formatRemaining } from '../model/format';
import type { ModuleStatus } from '../module/manager';
import { Icon } from './icons';

export interface Module {
  status: () => ModuleStatus;
  subscribe: (listener: () => void) => () => void;
  download: () => void;
  cancel: () => void;
}

export const useModule = ({ subscribe, status }: Module) => useSyncExternalStore(subscribe, status);

interface Props {
  module: Module;
  bytes: number;
  /** Pl. „Beszédfelismerő”, és tárgyesetben: „a beszédfelismerőt”. */
  name: string;
  object: string;
  children?: ReactNode;
}

/** Ahol egy funkcióhoz egy nagy, külön letöltendő rész kell: megmutatja, megvan-e, és itt letölthető. Ha megvan, nem foglal helyet. */
export function ModuleGate({ module, bytes, name, object, children }: Props) {
  const status = useModule(module);
  if (status.name === 'ready' || status.name === 'checking') return null;
  const downloading = status.name === 'downloading';
  return (
    <section className="module" aria-label={name}>
      <Icon name="download" size={26} />
      <div>
        <strong>{downloading ? `Letöltöm ${object}: ${Math.floor(status.ratio * 100)}%` : `Ehhez előbb le kell tölteni ${object}`}</strong>
        {downloading ? (
          <>
            <progress max={1} value={status.ratio} aria-label="Letöltés állapota" />
            <span>{formatBytes(status.ratio * bytes)} / {formatBytes(bytes)}{status.left !== null && `, még ${formatRemaining(status.left)}`}. Közben bezárhatod ezt az ablakot, és dolgozhatsz tovább.</span>
          </>
        ) : <span>Ingyenes, egyszer kell letölteni ({formatBytes(bytes)}, a Hugging Face oldaláról). {children}</span>}
        {status.name === 'failed' && <p className="error" role="alert">{status.message}</p>}
      </div>
      {downloading
        ? <button type="button" className="choice" onClick={module.cancel}>Mégse</button>
        : <button type="button" className="btn primary" onClick={module.download}>Letöltöm</button>}
    </section>
  );
}
