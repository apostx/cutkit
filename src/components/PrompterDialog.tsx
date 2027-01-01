import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { openCamera, type CameraRecording } from '../capture/record';
import { formatTime } from '../model/format';
import { TEMPOS, countWords, mistakeCuts, promptParts, savePrompter, savedPrompter, speakingTime, type Mistake, type PrompterSettings } from '../model/prompter';
import { placeSound } from '../audio/pcm';
import type { Range } from '../audio/silence';
import { detectSilences } from '../export/client';
import type { Source } from '../model/types';
import { Icon } from './icons';

interface Props {
  /** `mistakes`: az elrontottnak jelölt részek a felvételben, amik kimaradnak. */
  onDone: (source: Source, mistakes: Range[]) => void;
  onClose: () => void;
}

const COUNT = 3;

const silencesOf = (source: Source) => (source.hasAudio
  ? detectSilences(placeSound([{ sourceId: source.id, in: 0, out: source.duration, muted: false }]), new Map([[source.id, source]]), new AbortController().signal, () => {}).then(({ silences }) => silences, () => [])
  : Promise.resolve([]));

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
  /** Ahol elrontotta, a felvétel idejében. */
  const [mistakes, setMistakes] = useState<Mistake[]>([]);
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
  /** Hol tart a szövegben, 0–1, és mikor járt ott: ebből derül ki, mikor kezdte az elrontott mondatot. */
  const reading = useRef({ part: 0, trail: [] as { at: number; part: number }[], startedAt: 0, holdUntil: 0 });
  useEffect(() => {
    if (state !== 'recording') return;
    const el = roll.current!;
    const length = speakingTime(settings.text, 1) || 1;
    const now = reading.current;
    Object.assign(now, { part: 0, trail: [], startedAt: performance.now(), holdUntil: 0 });
    let [frame, last] = [0, now.startedAt];
    const step = (time: number) => {
      const passed = Math.max(0, time - last) / 1000;
      last = time;
      const room = el.scrollHeight - el.clientHeight;
      // Ha közben kézzel elgörgették, onnan megy tovább.
      if (room > 0 && Math.abs(el.scrollTop - now.part * room) > 2) now.part = el.scrollTop / room;
      if (!pace.current.paused && time > now.holdUntil) now.part = Math.min(1, now.part + (passed * pace.current.tempo) / length);
      if (room > 0) el.scrollTop = now.part * room;
      const at = (time - now.startedAt) / 1000;
      if (at - (now.trail[now.trail.length - 1]?.at ?? -1) > 0.1) now.trail.push({ at, part: now.part });
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [state]);

  /** Elrontotta: a szöveg visszaáll a mondat elejére, a felvétel megy tovább, a rossz rész pedig majd kimarad. */
  const spoiled = () => {
    const now = reading.current;
    const text = roll.current!.querySelector('p')!;
    const width = text.getBoundingClientRect();
    const spans = [...text.querySelectorAll('span')].map((span) => [...span.getClientRects()]);
    const [top, bottom] = [spans[0]?.[0]?.top ?? 0, spans[spans.length - 1]?.at(-1)?.bottom ?? 1];
    /** A mondatok kezdete a szövegben, 0–1; a soron belüli helyük is számít. */
    const starts = spans.map(([first]) => (first ? (first.top - top + (first.height * (first.left - width.left)) / width.width) / (bottom - top) : 0));
    const length = speakingTime(settings.text, settings.tempo) || 1;
    // Mire megnyomja a gombot, a szöveg már továbbment egy kicsit.
    const index = starts.reduce((found, start, i) => (start <= now.part - 0.8 / length ? i : found), 0);
    const start = starts[index] ?? 0;
    const at = (performance.now() - now.startedAt) / 1000;
    let from = at;
    for (let i = now.trail.length - 1; i >= 0 && now.trail[i].part >= start - 1e-3; i--) from = now.trail[i].at;
    setMistakes((old) => [...old, { from, at }]);
    now.part = start;
    now.holdUntil = performance.now() + 1200;
    now.trail.push({ at, part: -1 }); // innen új nekifutás: a következő hiba legfeljebb idáig nyúlik vissza
    const room = roll.current!.scrollHeight - roll.current!.clientHeight;
    if (room > 0) roll.current!.scrollTop = start * room;
  };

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
      const source = await current.stop(setProgress);
      onDone(source, mistakes.length === 0 ? [] : mistakeCuts(mistakes, await silencesOf(source), source.duration));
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
            <p>{settings.text.trim() ? promptParts(settings.text).map((part, i) => <span key={i}>{part}</span>) : 'Nincs szöveg, csak a kamera megy.'}</p>
          </div>
          {state === 'counting' && <p className="count" role="status">{count}</p>}
          <div className="prompter-foot">
            {state === 'standing' ? (
              <>
                <button type="button" className="choice" onClick={back}>Vissza</button>
                <button type="button" className="btn accent big" onClick={() => { roll.current!.scrollTop = 0; setSeconds(0); setMistakes([]); setPaused(false); setCount(COUNT); setState('counting'); }}><Icon name="camera" />Felvétel indítása</button>
              </>
            ) : state === 'recording' ? (
              <>
                <span className="recording" role="status"><span aria-hidden="true" />{formatTime(seconds, false)}</span>
                <button type="button" className="choice" aria-pressed={paused} aria-label={paused ? 'Szöveg tovább' : 'Szöveg áll'} onClick={() => setPaused(!paused)}><Icon name={paused ? 'play' : 'pause'} size={18} /><span className="desktop-only">{paused ? 'Szöveg tovább' : 'Szöveg áll'}</span></button>
                <button type="button" className="choice" title="A szöveg visszaáll a mondat elejére, a rossz rész kimarad" onClick={spoiled}><Icon name="undo" size={18} />Rontottam{mistakes.length > 0 && ` (${mistakes.length})`}</button>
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
              <p className="note">Írd be, mit szeretnél mondani. Felvétel közben a kép tetején gördül, a kamera közelében, így végig felé nézel. Ha elrontasz egy mondatot, koppints a „Rontottam” gombra: a szöveg visszaáll a mondat elejére, a rossz rész pedig magától kimarad.</p>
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
