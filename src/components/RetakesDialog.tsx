import { useEffect, useMemo, useRef, useState } from 'react';
import type { Range } from '../audio/silence';
import { formatTime } from '../model/format';
import { findRetakes, retakeCuts } from '../model/retakes';
import { toSegments } from '../model/timeline';
import { placeWords, type Transcript } from '../model/transcript';
import type { Clip, Segment, Source } from '../model/types';
import { toWrite } from '../speech/writer';
import { Icon } from './icons';
import { MiniPlayer, type MiniPlayerHandle } from './MiniPlayer';
import { SpeechInfo } from './SpeechModule';
import { WritingGate } from './Writing';

interface Props {
  clips: readonly Clip[];
  sources: Map<string, Source>;
  transcript: Transcript;
  onWrite: (segments: Segment[]) => void;
  onCut: (ranges: Range[], count: number) => void;
  onClose: () => void;
}

/** A többször elmondott mondatok: mindegyikből kiválasztható, melyik maradjon. */
export function RetakesDialog({ clips, sources, transcript, onWrite, onCut, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const player = useRef<MiniPlayerHandle>(null);
  const [now, setNow] = useState(0);
  const [until, setUntil] = useState<number | null>(null);
  useEffect(() => dialog.current?.showModal(), []);
  const complete = useMemo(() => toWrite(toSegments(clips), sources, transcript).length === 0, [clips, sources, transcript]);
  const placed = useMemo(() => placeWords(transcript, clips), [transcript, clips]);
  const retakes = useMemo(() => findRetakes(placed), [placed]);
  /** Melyik változat marad; null, ha ehhez a mondathoz nem nyúlunk. Alapból az utolsó, mert azt szokták elfogadni. */
  const [choice, setChoice] = useState<Record<string, number | null>>({});
  const keptOf = (i: number) => choice[retakes[i].id] ?? (choice[retakes[i].id] === null || !retakes[i].sure ? null : retakes[i].takes.length - 1);
  const kept = retakes.flatMap((retake, i) => (keptOf(i) === null ? [] : [{ retake, take: keptOf(i)! }]));
  const cuts = retakeCuts(placed, kept, clips);
  const play = ({ from, to }: Range) => {
    player.current?.seek(Math.max(0, from - 0.1));
    setUntil(to + 0.1);
    player.current?.play();
  };

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="retakes-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="retakes-title">Ismételt mondatok</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      {retakes.length > 0 && (
        <>
          <MiniPlayer ref={player} clips={clips} sources={sources} time={now} onTime={(at) => {
            setNow(at);
            if (until !== null && at >= until) {
              setUntil(null);
              player.current?.pause();
            }
          }} />
          <p className="note">Ezeket többször is elmondtad. Válaszd ki, melyik maradjon; a többi változat kikerül, azzal együtt, amit közben mondtál.</p>
          <ol className="retakes">
            {retakes.map((retake, i) => (
              <li key={retake.id}>
                <fieldset>
                  <legend>{formatTime(retake.takes[0].from, false)} · {retake.takes.length} változat{!retake.sure && ' · nem biztos, hogy ismétlés'}</legend>
                  {retake.takes.map((take, n) => (
                    <div key={take.first} className={keptOf(i) === null || keptOf(i) === n ? '' : 'struck'}>
                      <button type="button" className="line-time" aria-label={`${n + 1}. változat meghallgatása`} onClick={() => play(take)}><Icon name="play" size={16} /></button>
                      <label><input type="radio" name={`retake-${retake.id}`} checked={keptOf(i) === n} onChange={() => setChoice((old) => ({ ...old, [retake.id]: n }))} /><span>{take.text}</span></label>
                    </div>
                  ))}
                  <label className="all-stay"><input type="radio" name={`retake-${retake.id}`} checked={keptOf(i) === null} onChange={() => setChoice((old) => ({ ...old, [retake.id]: null }))} /><span>Maradjon mind</span></label>
                </fieldset>
              </li>
            ))}
          </ol>
        </>
      )}
      <WritingGate clips={clips} sources={sources} transcript={transcript} onWrite={onWrite} purpose="Hogy megtaláljam, mit mondtál kétszer," />
      {complete && retakes.length === 0 && <p className="note">Nem találtam többször elmondott mondatot.</p>}
      <SpeechInfo />
      {retakes.length > 0 && (
        <div className="sheet-foot">
          <p className="note" aria-live="polite">{cuts.length === 0 ? 'Még semmi sincs kijelölve.' : `${kept.length} mondatból marad egy-egy, a videó ${formatTime(cuts.reduce((sum, { from, to }) => sum + to - from, 0))} rövidebb lesz. Egy lépésben visszavonható.`}</p>
          <button type="button" className="btn accent big" disabled={cuts.length === 0} onClick={() => { onCut(cuts, kept.length); dialog.current?.close(); }}><Icon name="split" />Kivágom a többit</button>
        </div>
      )}
    </dialog>
  );
}
