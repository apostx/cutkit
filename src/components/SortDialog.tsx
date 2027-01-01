import { useEffect, useMemo, useRef, useState } from 'react';
import type { Range } from '../audio/silence';
import { formatTime } from '../model/format';
import { addMark, dropped, keptAt, type Mark } from '../model/sort';
import { totalDuration } from '../model/timeline';
import type { Clip, Source } from '../model/types';
import { Icon } from './icons';
import { MiniPlayer, type MiniPlayerHandle } from './MiniPlayer';

interface Props {
  clips: readonly Clip[];
  sources: Map<string, Source>;
  time: number;
  onCut: (ranges: Range[]) => void;
  onClose: () => void;
}

const RATES = [1, 1.5, 2];

/** Gyors válogatás: nézés közben két gombbal jelölhető, mi kell és mi nem. */
export function SortDialog({ clips, sources, time, onCut, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const player = useRef<MiniPlayerHandle>(null);
  const [now, setNow] = useState(time);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [marks, setMarks] = useState<Mark[]>([]);
  const total = totalDuration(clips);
  useEffect(() => dialog.current?.showModal(), []);

  const drops = useMemo(() => dropped(marks, total), [marks, total]);
  const gone = drops.reduce((sum, { from, to }) => sum + to - from, 0);
  const keep = keptAt(marks, now);
  const press = (wanted: boolean) => {
    setMarks((old) => addMark(old, now, wanted, playing));
    if (!playing && now < total - 0.1) player.current?.play();
  };
  const onKey = (event: React.KeyboardEvent) => {
    const key = event.key.toLowerCase();
    if (event.ctrlKey || event.metaKey || event.altKey || (event.target as HTMLElement).tagName === 'INPUT') return;
    if (key === 'k') press(true);
    else if (key === 'n') press(false);
    else if (key === ' ') {
      if (playing) player.current?.pause();
      else player.current?.play();
    } else if (key === 'arrowleft' || key === 'arrowright') player.current?.jump(Math.min(total, Math.max(0, now + (key === 'arrowleft' ? -5 : 5))));
    else return;
    event.preventDefault();
  };

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="sort-title" onClose={onClose} onKeyDown={onKey}>
      <div className="sheet-head">
        <h2 id="sort-title">Gyors válogatás</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <MiniPlayer ref={player} clips={clips} sources={sources} time={now} onTime={setNow} onPlaying={setPlaying} rate={rate} />
      <div className="sort-bar" aria-hidden="true">
        {drops.map(({ from, to }) => <span key={from} style={{ left: `${(from / total) * 100}%`, width: `${((to - from) / total) * 100}%` }} />)}
        <i style={{ left: `${(now / total) * 100}%` }} />
      </div>
      <div className="sort-keys">
        <button type="button" className="keep" aria-pressed={keep} onClick={() => press(true)}><Icon name="check" />Kell</button>
        <button type="button" className="drop" aria-pressed={!keep} onClick={() => press(false)}><Icon name="trash" />Nem kell</button>
      </div>
      <p className="note">Nézd végig, és nyomd meg a megfelelő gombot, amikor változik. Onnantól az érvényes, amíg mást nem nyomsz.<span className="desktop-only"> Billentyűvel: K = kell, N = nem kell, nyilakkal 5 másodpercet ugrik.</span></p>
      <fieldset className="sizes">
        <legend>Lejátszás sebessége</legend>
        {RATES.map((r) => <button type="button" key={r} aria-pressed={r === rate} onClick={() => setRate(r)}>{r.toLocaleString('hu')}×</button>)}
      </fieldset>
      <div className="sheet-foot">
        <p className="note" aria-live="polite">{drops.length === 0 ? 'Még semmit sem jelöltél ki kivágásra.' : `${drops.length} részt veszek ki, összesen ${formatTime(gone, false)}. Marad ${formatTime(total - gone, false)}.`}</p>
        <button type="button" className="btn accent big" disabled={drops.length === 0 || total - gone < 0.1} onClick={() => { onCut(drops); dialog.current?.close(); }}><Icon name="split" />Kivágom, ami nem kell</button>
      </div>
    </dialog>
  );
}
