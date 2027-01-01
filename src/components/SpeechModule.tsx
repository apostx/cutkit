import { useSyncExternalStore } from 'react';
import { formatBytes, formatRemaining } from '../model/format';
import { cancelSpeech, deleteSpeech, downloadSpeech, speechBytes, speechStatus, subscribeSpeech } from '../speech/manager';
import { Icon } from './icons';

export const useSpeech = () => useSyncExternalStore(subscribeSpeech, speechStatus);

/** Munka közben kb. 2,5 GB memória kell. A böngésző legfeljebb 8 GB-ot árul el, és nem mindegyik mondja meg. */
const smallMemory = ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) < 8;

/** Ahol egy funkcióhoz a beszédfelismerő kell: megmutatja, megvan-e, és itt letölthető. Ha megvan, nem foglal helyet. */
export function SpeechGate() {
  const status = useSpeech();
  if (status.name === 'ready' || status.name === 'checking') return null;
  const downloading = status.name === 'downloading';
  return (
    <section className="module" aria-label="Beszédfelismerő">
      <Icon name="download" size={26} />
      <div>
        <strong>{downloading ? `Letöltöm a beszédfelismerőt: ${Math.floor(status.ratio * 100)}%` : 'Ehhez előbb le kell tölteni a beszédfelismerőt'}</strong>
        {downloading ? (
          <>
            <progress max={1} value={status.ratio} aria-label="Letöltés állapota" />
            <span>{formatBytes(status.ratio * speechBytes)} / {formatBytes(speechBytes)}{status.left !== null && `, még ${formatRemaining(status.left)}`}. Közben bezárhatod ezt az ablakot, és dolgozhatsz tovább.</span>
          </>
        ) : (
          <span>
            Ingyenes, egyszer kell letölteni ({formatBytes(speechBytes)}, a Hugging Face oldaláról). A gépeden fut, a hangod nem megy sehová.
            {smallMemory && ' Ezen a gépen kevés lehet hozzá a memória.'}
          </span>
        )}
        {status.name === 'failed' && <p className="error" role="alert">{status.message}</p>}
      </div>
      {downloading
        ? <button type="button" className="choice" onClick={cancelSpeech}>Mégse</button>
        : <button type="button" className="btn primary" onClick={downloadSpeech}>Letöltöm</button>}
    </section>
  );
}

/** Kis jelzés a fejlécben, amíg a letöltés a háttérben megy. */
export function SpeechPill({ onOpen }: { onOpen: () => void }) {
  const status = useSpeech();
  if (status.name !== 'downloading') return null;
  return (
    <button type="button" className="pill" onClick={onOpen} title="Beszédfelismerő letöltése">
      <Icon name="download" size={18} />{Math.floor(status.ratio * 100)}%
      <span className="pill-bar" style={{ width: `${status.ratio * 100}%` }} />
    </button>
  );
}

/** Mi van letöltve, és hogyan lehet törölni. Semmit sem mutat, ha nincs mit. */
export function SpeechInfo() {
  const status = useSpeech();
  if (status.name !== 'ready') return null;
  return (
    <p className="note small">
      Letöltve: beszédfelismerő, {formatBytes(speechBytes)} (<a href="https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3" target="_blank" rel="noreferrer">NVIDIA Parakeet</a>, CC BY 4.0).{' '}
      <button type="button" className="link" onClick={() => void deleteSpeech()}>Törlöm a gépről</button>
    </p>
  );
}
