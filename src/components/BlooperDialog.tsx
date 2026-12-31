import { useEffect, useRef, useState } from 'react';
import { blooperRange, type Blooper } from '../audio/bloopers';
import { RATE } from '../audio/loudness';
import { placeSound, sliceSound, soundDuration, speechOnly } from '../audio/pcm';
import type { Range } from '../audio/silence';
import { detectBloopers, previewSound } from '../export/client';
import { formatTime } from '../model/format';
import { toSegments, totalDuration } from '../model/timeline';
import type { Clip, Source } from '../model/types';
import { Icon } from './icons';

interface Props {
  clips: readonly Clip[];
  sources: Map<string, Source>;
  onClose: () => void;
  onCut: (ranges: Range[]) => void;
}

interface Item extends Blooper {
  keep: boolean;
  /** Az eredetileg javasolt kezdet. */
  suggested: number;
}

/** Ennyit hallunk a vágás előtt és után. */
const AROUND = 2.5;

export function BlooperDialog({ clips, sources, onClose, onCut }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [items, setItems] = useState<Item[] | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState<number | null>(null);
  const player = useRef<{ abort: AbortController; context: AudioContext } | null>(null);
  const total = totalDuration(clips);

  const stop = () => {
    player.current?.abort.abort();
    void player.current?.context.close();
    player.current = null;
    setPlaying(null);
  };

  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => stop, []);
  useEffect(() => {
    const abort = new AbortController();
    detectBloopers(placeSound(speechOnly(toSegments(clips))), sources, abort.signal, setProgress)
      // Előre csak azt jelöljük ki, ahol az újrakezdett mondat is egyezik; a többit a felhasználó dönti el.
      .then((found) => setItems(found.map((b) => ({ ...b, keep: !b.matched, suggested: b.start }))))
      .catch((problem) => { if (!abort.signal.aborted) setError((problem as Error).message); });
    return () => abort.abort();
  }, [clips, sources]);

  /** Lejátssza, hogyan szól majd a vágás: pár másodperc előtte, aztán rögtön a folytatás. */
  const listen = async (index: number) => {
    if (playing === index) return stop();
    stop();
    const context = new AudioContext({ sampleRate: RATE });
    void context.resume(); // iPhone-on csak a koppintás pillanatában indítható
    const abort = new AbortController();
    player.current = { abort, context };
    setPlaying(index);
    try {
      const { from, to } = blooperRange(items![index]);
      const sound = placeSound(toSegments(clips));
      const before = sliceSound(sound, Math.max(0, from - AROUND), from);
      const joined = [...before, ...sliceSound(sound, to, Math.min(total, to + AROUND), soundDuration(before))];
      const seconds = soundDuration(joined);
      const { before: pcm } = await previewSound(joined, seconds, sources, { level: false, denoise: false }, abort.signal);
      if (abort.signal.aborted) return;
      const buffer = context.createBuffer(2, pcm[0].length, RATE);
      pcm.forEach((channel, i) => buffer.copyToChannel(channel, i));
      const node = context.createBufferSource();
      node.buffer = buffer;
      node.connect(context.destination);
      node.onended = () => { if (!abort.signal.aborted) stop(); };
      node.start();
    } catch (problem) {
      if (abort.signal.aborted) return;
      stop();
      setError((problem as Error).message);
    }
  };

  const change = (index: number, next: Partial<Item>) => {
    stop();
    setItems((old) => old!.map((item, i) => (i === index ? { ...item, ...next } : item)));
  };

  const chosen = (items ?? []).filter((item) => !item.keep);

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="blooper-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="blooper-title">Bakik kivágása</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      {error ? <p className="error" role="alert">{error}</p> : !items ? (
        <>
          <p className="note">Megkeresem a dupla tapsokat…</p>
          <progress max={1} value={progress} aria-label="Keresés állapota" />
        </>
      ) : items.length === 0 ? (
        <div className="howto">
          <p><strong>Nem találtam dupla tapsot.</strong> Így használd a következő felvételnél:</p>
          <ol>
            <li>Ha elrontasz valamit, tapsolj kettőt.</li>
            <li>Tarts egy kis szünetet, és mondd újra a mondatot az elejétől.</li>
            <li>Vágáskor ezzel a gombbal az összes baki egyszerre kivágható.</li>
          </ol>
        </div>
      ) : (
        <>
          <ul className="bloopers">
            {items.map((item, i) => {
              const { from, to } = blooperRange(item);
              return (
                <li key={item.clap} className={item.keep ? 'off' : ''}>
                  <label className="check">
                    <input type="checkbox" checked={!item.keep} onChange={(e) => change(i, { keep: !e.target.checked })} />
                    <span>
                      <strong>{formatTime(from)} – {formatTime(to)}</strong>
                      <span>{(to - from).toLocaleString('hu', { maximumFractionDigits: 1 })} mp · {item.start !== item.suggested ? 'te állítottad be' : item.matched ? 'az újrakezdett mondat elejétől' : 'nem biztos, hallgasd meg'}</span>
                    </span>
                  </label>
                  <div className="blooper-tools">
                    <button type="button" className="choice" disabled={item.start >= item.starts.length - 1} onClick={() => change(i, { start: item.start + 1, keep: false })}><Icon name="stepBack" size={18} />Korábbról</button>
                    <button type="button" className="choice" disabled={item.start === 0} onClick={() => change(i, { start: item.start - 1, keep: false })}>Későbbről<Icon name="stepForward" size={18} /></button>
                    <button type="button" className="choice" aria-pressed={playing === i} onClick={() => listen(i)}><Icon name={playing === i ? 'stop' : 'play'} size={18} />Próba</button>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="sheet-foot">
            <p className="note">A „Próba” azt játssza le, hogyan szól majd a vágás.</p>
            <button type="button" className="btn accent big" disabled={chosen.length === 0} onClick={() => { onCut(chosen.map(blooperRange)); dialog.current?.close(); }}>
              <Icon name="split" />{chosen.length > 1 ? `Kivágom mind a ${chosen.length} bakit` : 'Kivágom'}
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
