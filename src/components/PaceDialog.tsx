import { useEffect, useMemo, useRef, useState } from 'react';
import { findStirs, type Stir } from '../export/client';
import { formatTime } from '../model/format';
import { PATIENCE, cutTimes, dullParts, onTimeline } from '../model/pace';
import { toSegments, totalDuration } from '../model/timeline';
import type { Clip, Source } from '../model/types';
import { Icon } from './icons';
import { MiniPlayer, type MiniPlayerHandle } from './MiniPlayer';

interface Props {
  clips: readonly Clip[];
  sources: Map<string, Source>;
  /** Amikor a képre kerül valami: címek, bevágások, ráközelítések, jelek eleje és vége. */
  events: readonly number[];
  /** Lassú ráközelítés a rész közepére; visszaadja, sikerült-e. */
  onFocus: (at: number) => void;
  onGo: (time: number) => void;
  onClose: () => void;
}

/** Hol áll túl sokáig a kép: a nézők ilyenkor kattintanak el a leggyakrabban. */
export function PaceDialog({ clips, sources, events, onFocus, onGo, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const player = useRef<MiniPlayerHandle>(null);
  const [now, setNow] = useState(0);
  const [patience, setPatience] = useState<number>(20);
  const [stirs, setStirs] = useState<Stir[] | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const first = useRef({ clips, sources });
  useEffect(() => {
    dialog.current?.showModal();
    const abort = new AbortController();
    findStirs(toSegments(first.current.clips), first.current.sources, abort.signal, setProgress).then(setStirs, (problem) => { if (!abort.signal.aborted) setError((problem as Error).message); });
    return () => abort.abort();
  }, []);
  const total = totalDuration(clips);
  const all = useMemo(() => [...cutTimes(clips), ...events, ...(stirs ?? []).flatMap(({ sourceId, time }) => onTimeline(clips, sourceId, time))], [clips, events, stirs]);
  const dull = useMemo(() => dullParts(clips, all, patience), [clips, all, patience]);

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="pace-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="pace-title">Tempóellenőrzés</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      {error ? <p className="error" role="alert">{error}</p> : !stirs ? (
        <>
          <p className="note">Megnézem, hol mozdul a kép…</p>
          <progress max={1} value={progress} aria-label="Nézés állapota" />
        </>
      ) : (
        <>
          <p className="note">Megmutatom, hol nem történik sokáig semmi a képen: nincs vágás, cím, bevágott kép vagy nagyobb mozgás. Hogy ez baj-e, azt te tudod: egy jó történetnél nem az.</p>
          <fieldset className="sizes">
            <legend>Mi számít hosszúnak?</legend>
            {PATIENCE.map((seconds) => <button type="button" key={seconds} aria-pressed={patience === seconds} onClick={() => setPatience(seconds)}>{seconds} mp</button>)}
          </fieldset>
          <MiniPlayer ref={player} clips={clips} sources={sources} time={now} onTime={setNow} />
          <div className="pace-strip" role="img" aria-label={`${dull.length} hosszú rész ${formatTime(total, false)} alatt`}>
            {dull.map(({ from, to }) => <span key={from} className="dull" style={{ left: `${(from / total) * 100}%`, width: `${((to - from) / total) * 100}%` }} />)}
            {all.map((at, i) => <i key={i} style={{ left: `${(at / total) * 100}%` }} />)}
            <b style={{ left: `${(now / total) * 100}%` }} />
          </div>
          {dull.length === 0 ? <p className="note"><strong>Nincs ilyen rész.</strong> {patience} másodpercenként mindig történik valami a képen.</p> : (
            <ul className="dull-parts" aria-label="Hosszú részek">
              {dull.map(({ from, to }) => (
                <li key={from}>
                  <button type="button" className="line-time" onClick={() => { player.current?.seek(from); player.current?.play(); }} aria-label={`Lejátszás innen: ${formatTime(from, false)}`}><Icon name="play" size={16} />{formatTime(from, false)}</button>
                  <span>{Math.round(to - from)} mp változás nélkül</span>
                  <button type="button" className="choice" title="Lágy ráközelítés a közepére" onClick={() => onFocus((from + to) / 2 - 2.5)}><Icon name="focus" size={18} />Ráközelítek</button>
                  <button type="button" className="choice" onClick={() => { onGo((from + to) / 2); dialog.current?.close(); }}>Odaugrom</button>
                </li>
              ))}
            </ul>
          )}
          {dull.length > 0 && <p className="note">Segíthet egy vágás, egy bevágott kép, egy cím, vagy a „Ráközelítek”: a rész közepén öt másodpercre kicsit közelebb úszik a kép. Ehhez mentéskor újra kell kódolni a videót.</p>}
        </>
      )}
    </dialog>
  );
}
