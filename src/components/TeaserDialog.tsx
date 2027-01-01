import { useEffect, useMemo, useRef, useState } from 'react';
import { formatTime } from '../model/format';
import { suggestTeasers } from '../model/suggest';
import { addTeaser, totalDuration } from '../model/timeline';
import { placeWords, type Transcript } from '../model/transcript';
import type { Clip, Dissolve, Source } from '../model/types';
import { Icon } from './icons';
import { MiniPlayer, type MiniPlayerHandle } from './MiniPlayer';

interface Props {
  clips: readonly Clip[];
  sources: Map<string, Source>;
  time: number;
  transcript: Transcript;
  onSave: (clips: Clip[]) => void;
  onClose: () => void;
}

const AFTER: [Dissolve['kind'] | null, string][] = [['black', 'Feketén át'], ['whip', 'Gyors elrántás'], ['zoom', 'Közelítve'], [null, 'Semmi']];
const LONGEST = 20;

/** Ízelítő: egy jó pillanat a videó legelejére, hogy a néző maradjon. Az eredeti helyén is megmarad. */
export function TeaserDialog({ clips, sources, time, transcript, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const player = useRef<MiniPlayerHandle>(null);
  /** A korábbi ízelítő nélkül válogatunk. */
  const main = useMemo(() => clips.filter((c) => !c.teaser), [clips]);
  const before = totalDuration(clips) - totalDuration(main);
  const total = totalDuration(main);
  const [now, setNow] = useState(() => Math.min(Math.max(0, time - before), Math.max(0, total - 1)));
  const [from, setFrom] = useState(now);
  const [to, setTo] = useState(Math.min(total, now + 5));
  const [after, setAfter] = useState<Dissolve['kind'] | null>('black');
  const [until, setUntil] = useState<number | null>(null);
  useEffect(() => dialog.current?.showModal(), []);
  const ideas = useMemo(() => suggestTeasers(placeWords(transcript, main)), [transcript, main]);
  const length = to - from;
  const problem = length < 0.95 ? 'A vége az eleje után legyen, legalább 1 másodperccel.' : length > LONGEST ? `Az ízelítő legyen rövid, legfeljebb ${LONGEST} másodperc.` : null;
  const play = (a: number, b: number) => {
    player.current?.seek(a);
    setUntil(b);
    player.current?.play();
  };

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="teaser-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="teaser-title">Ízelítő az elejére</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <p className="note">Egy izgalmas pár másodperc a videó közepéből a legelejére kerül, hogy a néző tudja, mire várjon. Az eredeti helyén is megmarad; a címek, a zene váltása és a hangeffektek csak ott szólnak.</p>
      <MiniPlayer ref={player} clips={main} sources={sources} time={now} onTime={(at) => {
        setNow(at);
        if (until !== null && at >= until) {
          setUntil(null);
          player.current?.pause();
        }
      }} />
      <div className="range">
        <button type="button" className="choice" onClick={() => { setFrom(now); if (to <= now) setTo(Math.min(total, now + 5)); }}>Innen induljon</button>
        <strong>{formatTime(from)} – {formatTime(to)}<span>{length.toLocaleString('hu', { maximumFractionDigits: 1 })} mp</span></strong>
        <button type="button" className="choice" onClick={() => setTo(now)}>Eddig tartson</button>
      </div>
      <button type="button" className="choice" disabled={problem !== null} onClick={() => play(from, to)}><Icon name="play" size={18} />Meghallgatom</button>
      {ideas.length > 0 && (
        <section className="captions" aria-label="Javaslatok">
          <h3>Ezek jók lehetnek</h3>
          <ol className="ideas">
            {ideas.map((idea) => (
              <li key={idea.from}>
                <button type="button" onClick={() => { setFrom(Math.max(0, idea.from - 0.1)); setTo(Math.min(total, idea.to + 0.2)); play(Math.max(0, idea.from - 0.1), idea.to + 0.2); }}>
                  <strong>{formatTime(idea.from, false)} · {Math.round(idea.to - idea.from)} mp<span>{idea.why}</span></strong>
                  <span>{idea.text}</span>
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}
      <fieldset className="sizes corners">
        <legend>Mi legyen utána, a videó kezdete előtt?</legend>
        {AFTER.map(([kind, label]) => <button type="button" key={label} aria-pressed={after === kind} onClick={() => setAfter(kind)}>{label}</button>)}
      </fieldset>
      <div className="sheet-foot">
        {problem && <p className="error" role="alert">{problem}</p>}
        <div className="title-actions">
          {before > 0 && <button type="button" className="btn big" onClick={() => { onSave(main); dialog.current?.close(); }}><Icon name="trash" />Kiveszem</button>}
          <button type="button" className="btn primary big" disabled={problem !== null} onClick={() => { onSave(addTeaser(main, from, to, after && { kind: after, length: 0.5 })); dialog.current?.close(); }}><Icon name="check" />{before > 0 ? 'Lecserélem' : 'Az elejére teszem'}</button>
        </div>
      </div>
    </dialog>
  );
}
