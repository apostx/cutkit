import { useEffect, useRef, useState } from 'react';
import type { PlacedSegment } from '../audio/pcm';
import { formatTime } from '../model/format';
import type { PlacedTitle } from '../model/titles';
import type { Source } from '../model/types';
import { transcribe } from '../speech/client';
import { toLines, type Line } from '../speech/lines';
import { SpeechGate, SpeechInfo, useSpeech } from './SpeechModule';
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

export function CaptionPanel({ sound, sources, lines, time, onLines, onText, onClear, onSeek, onBusy }: Props) {
  const ready = useSpeech().name === 'ready';
  /** 0–1: hol tart a leírás; null, ha nem fut. */
  const [step, setStep] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [silent, setSilent] = useState(false);
  const running = useRef<AbortController | null>(null);
  const list = useRef<HTMLOListElement>(null);
  /** Most készült el: odagörgetünk, mert a lista a gomb helyén, a lap alján jelenik meg. */
  const fresh = useRef(false);

  useEffect(() => () => running.current?.abort(), []);

  const write = async () => {
    const abort = new AbortController();
    running.current = abort;
    setError(null);
    setSilent(false);
    setStep(0);
    onBusy(true);
    try {
      const { words, total } = await transcribe(sound, sources, abort.signal, setStep);
      const found = toLines(words, total);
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
      }
    }
  };

  useEffect(() => {
    if (!fresh.current || step !== null || !list.current) return;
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
      {step !== null ? (
        <>
          <p className="note" aria-live="polite">{step === 0 ? 'Elindítom a beszédfelismerőt…' : 'Leírom, mi hangzik el…'}</p>
          <progress max={1} value={step === 0 ? undefined : step} aria-label="Felirat állapota" />
          <button type="button" className="choice" onClick={cancel}>Mégse</button>
        </>
      ) : lines.length === 0 ? (
        <>
          <p className="note">
            {silent ? 'Ebben a részletben nem hallottam beszédet.' : 'Leírom, mit mondasz, és a szöveg a képre kerül. Utána át kell nézned: nagyjából minden hatodik szó hibás.'}
          </p>
          <button type="button" className="choice" disabled={!ready} onClick={write}><Icon name="captions" size={20} />Felirat készítése</button>
          <SpeechGate />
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
            <button type="button" className="choice" disabled={!ready} onClick={write}>Újra leírom</button>
            <button type="button" className="choice" onClick={onClear}><Icon name="trash" size={18} />Felirat törlése</button>
          </div>
        </>
      )}
      <SpeechInfo />
    </section>
  );
}
