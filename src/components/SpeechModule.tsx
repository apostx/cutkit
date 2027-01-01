import { formatBytes } from '../model/format';
import { deleteSpeech, speech, speechBytes } from '../speech/manager';
import { Icon } from './icons';
import { ModuleGate, useModule } from './ModuleGate';

export const useSpeech = () => useModule(speech);

/** Munka közben kb. 2,5 GB memória kell. A böngésző legfeljebb 8 GB-ot árul el, és nem mindegyik mondja meg. */
const smallMemory = ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) < 8;

/** Ahol egy funkcióhoz a beszédfelismerő kell: megmutatja, megvan-e, és itt letölthető. */
export function SpeechGate() {
  return (
    <ModuleGate module={speech} bytes={speechBytes} name="Beszédfelismerő" object="a beszédfelismerőt">
      A gépeden fut, a hangod nem megy sehová.{smallMemory && ' Ezen a gépen kevés lehet hozzá a memória.'}
    </ModuleGate>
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
