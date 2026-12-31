import { useEffect, useRef, useState } from 'react';
import type { PlacedSegment } from '../audio/pcm';
import { formatBytes, formatTime } from '../model/format';
import type { PlacedTitle } from '../model/titles';
import type { Source } from '../model/types';
import { writeCaptions } from '../speech/client';
import type { Line } from '../speech/lines';
import { MODEL_BYTES, hasModel, removeModel } from '../speech/model';
import type { CaptionStep } from '../speech/worker';
import { Icon } from './icons';

interface Props {
  /** A részlet hangja, nullától kezdve. */
  sound: PlacedSegment[];
  sources: Map<string, Source>;
  /** A részletre eső sorok, a kész videó idejében; az éppen kiürítettek is. */
  lines: PlacedTitle[];
  time: number;
  onLines: (lines: Line[]) => void;
  onText: (id: string, text: string) => void;
  onClear: () => void;
  onSeek: (time: number) => void;
  onBusy: (busy: boolean) => void;
}

/** Munka közben kb. 2,5 GB memória kell. A böngésző legfeljebb 8 GB-ot árul el, és nem mindegyik mondja meg. */
const smallMemory = ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) < 8;

const STEPS: Record<CaptionStep, string> = {
  download: 'Letöltöm a beszédfelismerőt',
  prepare: 'Elindítom a beszédfelismerőt',
  write: 'Leírom, mi hangzik el',
};

export function CaptionPanel({ sound, sources, lines, time, onLines, onText, onClear, onSeek, onBusy }: Props) {
  const [ready, setReady] = useState<boolean | null>(null);
  const [step, setStep] = useState<{ name: CaptionStep; ratio: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [silent, setSilent] = useState(false);
  const running = useRef<AbortController | null>(null);
  const list = useRef<HTMLOListElement>(null);
  /** Most készült el: odagörgetünk, mert a lista a gomb helyén, a lap alján jelenik meg. */
  const fresh = useRef(false);

  useEffect(() => {
    void hasModel().then(setReady);
    return () => running.current?.abort();
  }, []);

  const write = async () => {
    const abort = new AbortController();
    running.current = abort;
    setError(null);
    setSilent(false);
    setStep({ name: ready ? 'prepare' : 'download', ratio: 0 });
    onBusy(true);
    try {
      const found = await writeCaptions(sound, sources, abort.signal, (name, ratio) => setStep({ name, ratio }));
      setSilent(found.length === 0);
      fresh.current = true;
      onLines(found);
    } catch (problem) {
      if (!abort.signal.aborted) setError((problem as Error).message);
    } finally {
      if (running.current === abort) {
        running.current = null;
        setStep(null);
        onBusy(false);
        void hasModel().then(setReady);
      }
    }
  };

  useEffect(() => {
    if (!fresh.current || step || !list.current) return;
    fresh.current = false;
    list.current.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [step, lines]);

  const cancel = () => {
    running.current?.abort();
    running.current = null;
    setStep(null);
    onBusy(false);
  };

  const doubtful = lines.filter(({ title }) => title.unsure).length;
  return (
    <section className="captions" aria-label="Felirat">
      <h3>Felirat</h3>
      {error && <p className="error" role="alert">{error}</p>}
      {step ? (
        <>
          <p className="note" aria-live="polite">
            {STEPS[step.name]}{step.name === 'download' ? `: ${formatBytes(step.ratio * MODEL_BYTES)} / ${formatBytes(MODEL_BYTES)}. Ez csak egyszer kell.` : '…'}
          </p>
          <progress max={1} value={step.name === 'prepare' ? undefined : step.ratio} aria-label="Felirat állapota" />
          <button type="button" className="choice" onClick={cancel}>Mégse</button>
        </>
      ) : lines.length === 0 ? (
        <>
          <p className="note">
            {silent ? 'Ebben a részletben nem hallottam beszédet.' : 'Leírom, mit mondasz, és a szöveg a képre kerül. Utána át kell nézned: nagyjából minden hatodik szó hibás.'}
            {ready === false && ` Első alkalommal letöltök hozzá ${formatBytes(MODEL_BYTES)}-ot a Hugging Face oldaláról. A hangod nem hagyja el a gépedet.`}
            {smallMemory && ' Ezen a gépen kevés lehet a memória; előtte zárd be a többi lapot.'}
          </p>
          <button type="button" className="choice" disabled={ready === null} onClick={write}><Icon name="captions" size={20} />Felirat készítése</button>
        </>
      ) : (
        <>
          <p className="note">
            {doubtful > 0 ? `Javítsd ki, ami hibás. ${doubtful} sort sárgával megjelöltem, ott a legvalószínűbb a hiba, de a többit is olvasd el.` : 'Javítsd ki, ami hibás. Az üresen hagyott sor nem jelenik meg.'}
          </p>
          <ol className="caption-lines" ref={list}>
            {lines.map(({ from, to, title }) => (
              <li key={title.id} className={`${title.unsure ? 'unsure' : ''}${time >= from && time < to ? ' now' : ''}`}>
                <button type="button" aria-label={`Ugrás ide: ${formatTime(from)}`} onClick={() => onSeek(from + 0.02)}>{formatTime(from)}</button>
                <input type="text" value={title.text} maxLength={80} aria-label={`Felirat ${formatTime(from)}${title.unsure ? ', ellenőrizd' : ''}`}
                  onFocus={() => onSeek(from + 0.02)} onChange={(e) => onText(title.id, e.target.value)} />
              </li>
            ))}
          </ol>
          <div className="caption-tools">
            <button type="button" className="choice" onClick={write}>Újra leírom</button>
            <button type="button" className="choice" onClick={onClear}><Icon name="trash" size={18} />Felirat törlése</button>
          </div>
        </>
      )}
      {!step && (
        <p className="note small">
          Beszédfelismerő: <a href="https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3" target="_blank" rel="noreferrer">NVIDIA Parakeet TDT 0.6b v3</a> (CC BY 4.0).
          {ready && <> <button type="button" className="link" onClick={() => void removeModel().then(() => setReady(false))}>Törlöm a gépről ({formatBytes(MODEL_BYTES)})</button></>}
        </p>
      )}
    </section>
  );
}
