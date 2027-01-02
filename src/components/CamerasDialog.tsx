import { useEffect, useMemo, useRef, useState } from 'react';
import type { Range } from '../audio/silence';
import type { Talkers } from '../audio/talkers';
import { alignSound, listenTalkers } from '../export/client';
import type { Camera } from '../model/project';
import { addMark, dropped, keptAt, marksOfTurns, type Mark } from '../model/sort';
import { totalDuration } from '../model/timeline';
import type { Clip, Source } from '../model/types';
import { Icon } from './icons';
import { MiniPlayer, type MiniPlayerHandle } from './MiniPlayer';

interface Props {
  /** A vágás úgy, mintha mindent a fő kamera vett volna fel. */
  clips: readonly Clip[];
  sources: Map<string, Source>;
  main: Source;
  time: number;
  /** A már beállított második kamera, és hogy mikor látszik. */
  value: { source: Source; offset: number; ranges: Range[] } | null;
  onRead: (file: File) => Promise<Source>;
  /** A második kamera képe a megadott részeken, a többin a fő felvétel. */
  preview: (camera: Camera, ranges: Range[]) => Clip[];
  onSave: (source: Source, camera: Camera, ranges: Range[]) => void;
  onRemove: () => void;
  onClose: () => void;
}

const SURE = 1.3;
/** Magától váltáskor ennyi másodpercenként; kicsit változó, hogy ne legyen gépies. */
const RHYTHM = [8, 5, 7, 4, 9, 6];

/** Két, egyszerre felvett kamera: hang alapján összeigazítva, a képre koppintva váltható. */
export function CamerasDialog({ clips: given, sources, main, time, value, onRead, preview, onSave, onRemove, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [clips] = useState(given); // amíg nyitva van, nem változik
  const input = useRef<HTMLInputElement>(null);
  const running = useRef<AbortController | null>(null);
  const [first, second] = [useRef<MiniPlayerHandle>(null), useRef<MiniPlayerHandle>(null)];
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [other, setOther] = useState<{ source: Source; offset: number } | null>(value);
  const [marks, setMarks] = useState<Mark[]>(() => value?.ranges.flatMap(({ from, to }) => [{ time: from, keep: false }, { time: to, keep: true }]) ?? []);
  const [now, setNow] = useState(time);
  const [playing, setPlaying] = useState(false);
  const total = totalDuration(clips);
  useEffect(() => {
    dialog.current?.showModal();
    return () => running.current?.abort();
  }, []);

  const camera = useMemo((): Camera | null => other && { id: other.source.id, duration: other.source.duration, offset: other.offset }, [other]);
  const library = useMemo(() => (other ? new Map([...sources, [other.source.id, other.source]]) : sources), [sources, other]);
  const whole = useMemo(() => (camera ? preview(camera, [{ from: 0, to: total }]) : []), [camera, clips, total]);
  const ranges = useMemo(() => dropped(marks, total), [marks, total]);
  const overlap = camera ? whole.filter((c) => c.sourceId === camera.id).length > 0 : false;
  const live = keptAt(marks, now);

  const pick = async (file: File) => {
    const abort = new AbortController();
    running.current = abort;
    setError(null);
    setProgress(0);
    try {
      const source = await onRead(file);
      if (source.sound || source.still) throw new Error('Ez nem videó.');
      if (!source.hasAudio) throw new Error('Ebben a videóban nincs hang, ezért nem tudom az elsőhöz igazítani.');
      const found = await alignSound(main.dub?.file ?? main.file, file, abort.signal, setProgress);
      if (found.sure < SURE) throw new Error('Nem találtam egyezést a két hang között. Biztosan ugyanakkor készültek? Segít, ha a felvétel elején tapsolsz egyet.');
      setOther({ source, offset: found.offset + (main.dub?.offset ?? 0) });
      setMarks([]);
      setTalkers(undefined);
    } catch (problem) {
      if (!abort.signal.aborted) setError((problem as Error).message);
    } finally {
      setProgress(null);
    }
  };
  const moveOn = (t: number) => {
    setNow(t);
    // A második lejátszó a fő után megy; csak akkor nyúlunk hozzá, ha látszik a csúszás.
    if (!playing) second.current?.seek(t);
  };
  const switchTo = (keep: boolean) => setMarks((old) => addMark(old, now, keep, false));
  /** Ki mikor beszél; `undefined`, amíg meg nem hallgattuk. */
  const [talkers, setTalkers] = useState<Talkers | undefined>(undefined);
  const [swapped, setSwapped] = useState(false);
  const [listening, setListening] = useState<number | null>(null);
  const showTalkers = (found: Talkers, swap: boolean) => {
    setTalkers(found);
    setSwapped(swap);
    if (found) setMarks(marksOfTurns(found, clips, main.id, swap));
  };
  const listen = async () => {
    if (talkers) return showTalkers(talkers, swapped);
    const abort = new AbortController();
    running.current = abort;
    first.current?.pause();
    setError(null);
    setListening(0);
    try {
      showTalkers(await listenTalkers(main.file, other!.source.file, other!.offset, abort.signal, setListening), false);
    } catch (problem) {
      if (!abort.signal.aborted) setError((problem as Error).message);
    } finally {
      setListening(null);
    }
  };
  const auto = () => {
    const next: Mark[] = [];
    let at = 0;
    for (let i = 0; (at += RHYTHM[i % RHYTHM.length]) < total - 2; i++) next.push({ time: at, keep: i % 2 === 1 });
    setMarks(next);
  };
  const onKey = (event: React.KeyboardEvent) => {
    if (!other || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === '1' || event.key === '2') switchTo(event.key === '1');
    else return;
    event.preventDefault();
  };

  return (
    <dialog ref={dialog} className="sheet wide" aria-labelledby="cameras-title" onClose={onClose} onKeyDown={onKey}>
      <div className="sheet-head">
        <h2 id="cameras-title">Két kamera</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <input ref={input} type="file" accept="video/*,.mp4,.mov,.mkv,.webm" hidden data-testid="camera-input" onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) void pick(file);
      }} />
      {error && <p className="error" role="alert">{error}</p>}
      {progress !== null ? (
        <>
          <p className="note">Összehasonlítom a két felvétel hangját…</p>
          <progress max={1} value={progress} aria-label="Igazítás állapota" />
        </>
      ) : !other || !camera ? (
        <>
          <p>Két géppel vetted fel ugyanazt? Válaszd ki a másik videót is. A hangjuk alapján összeigazítom őket, utána bármikor válthatsz a két kép között.</p>
          <p className="note">Végig az első felvétel hangja szól (<strong>{main.name}</strong>).</p>
          <button type="button" className="btn primary big" onClick={() => input.current?.click()}><Icon name="plus" />Másik videó kiválasztása</button>
        </>
      ) : !overlap ? (
        <>
          <p>A két felvétel összeillik, de a vágásban megmaradt részeken a második kamera épp nem vett fel.</p>
          <button type="button" className="btn big" onClick={() => input.current?.click()}>Másik videó kiválasztása</button>
        </>
      ) : (
        <>
          <p className="note">Indítsd el, és koppints arra a képre, amelyik épp látsszon.<span className="desktop-only"> Billentyűvel: 1 és 2.</span></p>
          <div className="cameras">
            {([[true, '1. kamera', clips, first], [false, '2. kamera', whole, second]] as const).map(([own, label, list, ref]) => (
              <button type="button" key={label} className="camera" aria-pressed={live === own} onClick={() => switchTo(own)}>
                <MiniPlayer ref={ref} bare raw silent={!own} clips={list} sources={library} time={now} onTime={own ? moveOn : () => {}}
                  onPlaying={own ? (value) => {
                    setPlaying(value);
                    if (value) second.current?.play();
                    else second.current?.pause();
                  } : undefined} />
                <span>{live === own && <Icon name="check" size={18} />}{label}</span>
              </button>
            ))}
          </div>
          <div className="mini-controls">
            <button type="button" className="round" aria-label={playing ? 'Szünet' : 'Lejátszás'} onClick={() => (playing ? first.current?.pause() : first.current?.play())}><Icon name={playing ? 'pause' : 'play'} size={20} /></button>
            <div className="camera-line">
              <input type="range" min={0} max={total} step={0.01} value={now} aria-label="Hely a videóban" onChange={(e) => { first.current?.seek(Number(e.target.value)); second.current?.seek(Number(e.target.value)); }} />
              <div className="sort-bar two" aria-hidden="true">{ranges.map(({ from, to }) => <span key={from} style={{ left: `${(from / total) * 100}%`, width: `${((to - from) / total) * 100}%` }} />)}</div>
            </div>
          </div>
          <div className="title-actions">
            <button type="button" className="choice" disabled={listening !== null || !main.hasAudio} onClick={listen}><Icon name="mic" size={18} />{listening !== null ? `Figyelem, ki beszél: ${Math.floor(listening * 100)}%` : 'Aki beszél, azt mutassa'}</button>
            <button type="button" className="choice" onClick={auto}>Váltogassa magától</button>
            <button type="button" className="choice" disabled={marks.length === 0} onClick={() => setMarks([])}>Elölről kezdem</button>
          </div>
          {talkers === null && <p className="note" role="status">Nem tudom megkülönböztetni, ki beszél: a két kamera egyforma messze volt a beszélőktől, vagy végig csak egy ember beszél. Váltogathatod kézzel, vagy rábízhatod a „Váltogassa magától” gombra.</p>}
          {talkers && <p className="note">A kamerához közelebb ülő beszélőt mutatja. Ha pont fordítva kellene: <button type="button" className="link" onClick={() => showTalkers(talkers, !swapped)}>Csere</button></p>}
          <p className="note" aria-live="polite">{ranges.length === 0 ? 'Most végig az 1. kamera látszik.' : `A 2. kamera ${ranges.length} részen látszik.`}</p>
          <div className="title-actions">
            {value && <button type="button" className="btn big" onClick={() => { onRemove(); dialog.current?.close(); }}><Icon name="trash" />Csak az 1. kamera</button>}
            <button type="button" className="btn accent big" disabled={ranges.length === 0} onClick={() => { onSave(other.source, camera, ranges); dialog.current?.close(); }}><Icon name="check" />Kész</button>
          </div>
        </>
      )}
    </dialog>
  );
}
