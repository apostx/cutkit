import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { openCamera, type CameraRecording } from '../capture/record';
import { formatTime } from '../model/format';
import { TEMPOS, countWords, savePrompter, savedPrompter, speakingTime, type PrompterSettings } from '../model/prompter';
import type { Source } from '../model/types';
import { Icon } from './icons';

interface Props {
  onDone: (source: Source) => void;
  onClose: () => void;
}

const COUNT = 3;

/** Felvétel a kamerával, közben a szöveg a kép tetején gördül, hogy olvasás közben is a kamera felé nézz. */
export function PrompterDialog({ onDone, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const roll = useRef<HTMLDivElement>(null);
  const camera = useRef<CameraRecording | null>(null);
  const [settings, setSettings] = useState<PrompterSettings>(savedPrompter);
  const [state, setState] = useState<'ready' | 'asking' | 'standing' | 'counting' | 'recording' | 'saving'>('ready');
  const [count, setCount] = useState(COUNT);
  const [seconds, setSeconds] = useState(0);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const change = (next: Partial<PrompterSettings>) => setSettings((old) => {
    const now = { ...old, ...next };
    savePrompter(now);
    return now;
  });
  useEffect(() => {
    dialog.current?.showModal();
    return () => camera.current?.cancel();
  }, []);

  useEffect(() => {
    if (state !== 'counting') return;
    if (count === 0) {
      camera.current?.start();
      setState('recording');
      return;
    }
    const timer = setTimeout(() => setCount(count - 1), 1000);
    return () => clearTimeout(timer);
  }, [state, count]);
  useEffect(() => {
    if (state !== 'recording') return;
    const startedAt = performance.now();
    const timer = setInterval(() => setSeconds((performance.now() - startedAt) / 1000), 250);
    return () => clearInterval(timer);
  }, [state]);
  useEffect(() => {
    if (state !== 'recording' && state !== 'saving') return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [state]);

  /** A gördítés: a szöveg teljes magassága annyi idő alatt megy végig, amennyi alatt elmondható. Kézzel is görgethető közben. */
  const pace = useRef({ paused, tempo: settings.tempo });
  pace.current = { paused, tempo: settings.tempo };
  useEffect(() => {
    if (state !== 'recording') return;
    const el = roll.current!;
    const length = speakingTime(settings.text, 1) || 1;
    let [frame, last, at] = [0, performance.now(), el.scrollTop];
    const step = (now: number) => {
      const passed = (now - last) / 1000;
      last = now;
      // Ha közben kézzel elgörgették, onnan megy tovább.
      if (Math.abs(el.scrollTop - at) > 2) at = el.scrollTop;
      if (!pace.current.paused) {
        at = Math.min(el.scrollHeight - el.clientHeight, at + ((el.scrollHeight - el.clientHeight) * passed * pace.current.tempo) / length);
        el.scrollTop = at;
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [state]);

  const open = async () => {
    setError(null);
    setState('asking');
    try {
      camera.current = await openCamera(settings.facing);
      setState('standing');
    } catch (problem) {
      setError((problem as Error).message);
      setState('ready');
    }
  };
  const stop = async () => {
    const current = camera.current;
    if (!current) return;
    camera.current = null;
    setState('saving');
    setProgress(0);
    try {
      onDone(await current.stop(setProgress));
      dialog.current?.close();
    } catch (problem) {
      setError((problem as Error).message);
      setState('ready');
    }
  };
  const back = () => {
    camera.current?.cancel();
    camera.current = null;
    setState('ready');
  };
  const live = state === 'standing' || state === 'counting' || state === 'recording';
  const words = countWords(settings.text);

  return (
    <dialog ref={dialog} className={`sheet prompter${live ? ' live' : ''}`} aria-labelledby="prompter-title" onClose={onClose}
      onCancel={(e) => { if (state === 'recording' || state === 'saving' || state === 'counting') e.preventDefault(); }}>
      {live ? (
        <>
          <h2 id="prompter-title" className="sr-only">Felvétel súgógéppel</h2>
          <video className={settings.facing === 'user' ? 'mirror' : ''} muted autoPlay playsInline aria-label="A kamera képe" ref={(el) => { const view = camera.current?.view; if (el && view && el.srcObject !== view) el.srcObject = view; }} />
          <div className="roll" ref={roll} tabIndex={0} aria-label="A szöveged" style={{ '--letters': settings.letters } as CSSProperties}>
            <p>{settings.text.trim() || 'Nincs szöveg, csak a kamera megy.'}</p>
          </div>
          {state === 'counting' && <p className="count" role="status">{count}</p>}
          <div className="prompter-foot">
            {state === 'standing' ? (
              <>
                <button type="button" className="choice" onClick={back}>Vissza</button>
                <button type="button" className="btn accent big" onClick={() => { roll.current!.scrollTop = 0; setSeconds(0); setPaused(false); setCount(COUNT); setState('counting'); }}><Icon name="camera" />Felvétel indítása</button>
              </>
            ) : state === 'recording' ? (
              <>
                <span className="recording" role="status"><span aria-hidden="true" />{formatTime(seconds, false)}</span>
                <button type="button" className="choice" aria-pressed={paused} onClick={() => setPaused(!paused)}><Icon name={paused ? 'play' : 'pause'} size={18} />{paused ? 'Szöveg tovább' : 'Szöveg áll'}</button>
                <button type="button" className="btn accent" onClick={() => void stop()}><Icon name="stop" />Kész</button>
              </>
            ) : null}
          </div>
        </>
      ) : (
        <>
          <div className="sheet-head">
            <h2 id="prompter-title">Felvétel súgógéppel</h2>
            {state !== 'saving' && <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>}
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          {state === 'saving' ? (
            <>
              <p className="note">Előkészítem a vágáshoz…</p>
              <progress max={1} value={progress} aria-label="Előkészítés állapota" />
            </>
          ) : (
            <>
              <p className="note">Írd be, mit szeretnél mondani. Felvétel közben a kép tetején gördül, a kamera közelében, így végig felé nézel.</p>
              <label className="field">
                <span>A szöveged</span>
                <textarea rows={8} value={settings.text} maxLength={20000} placeholder="Sziasztok! Ma megmutatom…" onChange={(e) => change({ text: e.target.value })} />
              </label>
              {words > 0 && <p className="note">{words} szó, ebben a tempóban kb. {formatTime(Math.max(1, speakingTime(settings.text, settings.tempo)), false)}.</p>}
              <fieldset className="sizes">
                <legend>Tempó</legend>
                {TEMPOS.map(([tempo, label]) => <button type="button" key={tempo} aria-pressed={settings.tempo === tempo} onClick={() => change({ tempo })}>{label}</button>)}
              </fieldset>
              <label className="slide"><span>Betűméret</span>
                <input type="range" min={3} max={12} step={0.5} value={settings.letters} aria-label="Betűméret" onChange={(e) => change({ letters: Number(e.target.value) })} /></label>
              <fieldset className="sizes">
                <legend>Kamera</legend>
                <button type="button" aria-pressed={settings.facing === 'user'} onClick={() => change({ facing: 'user' })}>Elöl (önarckép)</button>
                <button type="button" aria-pressed={settings.facing === 'environment'} onClick={() => change({ facing: 'environment' })}>Hátul</button>
              </fieldset>
              <button type="button" className="btn primary big" disabled={state === 'asking'} onClick={() => void open()}><Icon name="camera" />{state === 'asking' ? 'Engedélyezd a kamerát…' : 'Tovább a kamerához'}</button>
            </>
          )}
        </>
      )}
    </dialog>
  );
}
