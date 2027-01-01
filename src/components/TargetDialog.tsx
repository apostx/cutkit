import { useEffect, useMemo, useRef, useState } from 'react';
import { placeSound, speechOnly } from '../audio/pcm';
import type { Range } from '../audio/silence';
import { detectSilences, type Silences } from '../export/client';
import { formatTime } from '../model/format';
import { cutsFor, findSpare, lengthAfter, planTarget, type Choice } from '../model/target';
import { GENTLE_SPEEDS, isMuted, toSegments, totalDuration } from '../model/timeline';
import { placeWords, type Transcript } from '../model/transcript';
import type { Clip, Segment, Source } from '../model/types';
import { speechPossible } from '../speech/manager';
import { toWrite } from '../speech/writer';
import { Icon } from './icons';
import { MiniPlayer, type MiniPlayerHandle } from './MiniPlayer';
import { WritingGate } from './Writing';

interface Props {
  clips: readonly Clip[];
  sources: Map<string, Source>;
  transcript: Transcript;
  onWrite: (segments: Segment[]) => void;
  onApply: (ranges: Range[], speed: number, length: number) => void;
  onClose: () => void;
}

/** Ennyi kimaradó mondat látszik egyszerre. */
const SHOWN = 30;

/** Célhossz: megmutatja, mit érdemes kivenni, hogy a videó beleférjen. */
export function TargetDialog({ clips, sources, transcript, onWrite, onApply, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const player = useRef<MiniPlayerHandle>(null);
  const total = totalDuration(clips);
  const [goal, setGoal] = useState(() => Math.max(10, total > 90 ? Math.floor((total * 0.8) / 60) * 60 || 60 : Math.round(total * 0.8)));
  const [now, setNow] = useState(0);
  const [until, setUntil] = useState<number | null>(null);
  const [found, setFound] = useState<Silences | null>(null);
  const [progress, setProgress] = useState(0);
  /** Amit a felhasználó a javaslathoz képest átállított; új célnál elölről indul. */
  const [own, setOwn] = useState<Partial<Choice>>({});
  useEffect(() => dialog.current?.showModal(), []);
  const audible = clips.some((c) => !c.fixed && !isMuted(c) && sources.get(c.sourceId)!.hasAudio);
  useEffect(() => {
    if (!audible) return setFound({ silences: [], noisy: false });
    const abort = new AbortController();
    detectSilences(placeSound(speechOnly(toSegments(clips))), sources, abort.signal, setProgress)
      .then(setFound).catch(() => { if (!abort.signal.aborted) setFound({ silences: [], noisy: false }); });
    return () => abort.abort();
  }, [clips, sources, audible]);

  const placed = useMemo(() => placeWords(transcript, clips), [transcript, clips]);
  const written = useMemo(() => toWrite(toSegments(clips), sources, transcript).length === 0 && placed.length > 0, [clips, sources, transcript, placed]);
  const spare = useMemo(() => found && findSpare(written ? placed : [], found.silences, clips), [found, written, placed, clips]);
  const advised = useMemo(() => spare && planTarget(goal, spare, placed, clips), [spare, goal, placed, clips]);
  const choice = advised && { ...advised, ...own };
  const cuts = useMemo(() => (choice && spare ? cutsFor(choice, spare, placed, clips) : []), [choice?.silence, choice?.hums, choice?.retakes, choice?.sentences, spare, placed, clips]);
  const after = choice ? lengthAfter(choice, cuts, clips) : total;
  const change = (next: Partial<Choice>) => setOwn({ ...own, ...next });
  const aim = (next: number) => {
    setGoal(Math.min(Math.max(next, 5), Math.max(5, Math.floor(total))));
    setOwn({});
  };
  const [minutes, seconds] = [Math.floor(goal / 60), Math.round(goal % 60)];

  /** A kimaradó mondatok időrendben, és pár további, ami még szóba jöhet. */
  const list = spare && choice ? [...spare.sentences.slice(0, Math.max(6, Math.min(SHOWN, choice.sentences.size + 4)))].sort((a, b) => a.from - b.from) : [];
  const play = (at: Range) => {
    player.current?.seek(Math.max(0, at.from - 0.1));
    setUntil(at.to + 0.1);
    player.current?.play();
  };
  const saves = (only: Partial<Choice>) => (spare ? total - lengthAfter({ silence: 'none', hums: false, retakes: false, sentences: new Set(), speed: 1, ...only }, cutsFor({ silence: 'none', hums: false, retakes: false, sentences: new Set(), speed: 1, ...only }, spare, placed, clips), clips) : 0);

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="target-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="target-title">Célhossz</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <div className="goal">
        <span>Legfeljebb ennyi legyen:</span>
        <input type="number" inputMode="numeric" min={0} max={600} value={minutes} aria-label="Perc" onChange={(e) => aim(Number(e.target.value) * 60 + seconds)} /><span>perc</span>
        <input type="number" inputMode="numeric" min={0} max={59} value={seconds} aria-label="Másodperc" onChange={(e) => aim(minutes * 60 + Number(e.target.value))} /><span>mp</span>
      </div>
      {!spare || !choice ? (
        <>
          <p className="note">Meghallgatom, mi maradhat ki…</p>
          <progress max={1} value={progress} aria-label="Keresés állapota" />
        </>
      ) : (
        <>
          <div className="outcome" aria-live="polite">
            <p><strong>{formatTime(total, false)}</strong><Icon name="right" size={26} /><strong>{formatTime(after, false)}</strong></p>
            <p className="note">{after <= goal + 0.5 ? 'Belefér.' : `Még ${formatTime(after - goal, false)} hiányzik a célhoz. ${written ? 'Jelölj be további mondatokat, vagy vágd meg kézzel.' : 'A szöveg ismeretében mondatokat is tudok ajánlani.'}`}</p>
          </div>
          {spare.short.length > 0 ? (
            <fieldset className="sizes">
              <legend>Szünetek</legend>
              {([['none', 'Maradnak', 0], ['long', '1 mp fölött', spare.long.length], ['short', '0,6 mp fölött', spare.short.length]] as const).map(([id, label, count]) => (
                <button type="button" key={id} disabled={id !== 'none' && count === 0} aria-pressed={choice.silence === id} onClick={() => change({ silence: id })}>{label}{count > 0 && <small>−{formatTime(saves({ silence: id }), false)}</small>}</button>
              ))}
            </fieldset>
          ) : <p className="note">Nincs benne kivehető szünet.</p>}
          {spare.hums.length > 0 && <label className="check"><input type="checkbox" checked={choice.hums} onChange={(e) => change({ hums: e.target.checked })} /><span><strong>„ööö”-k</strong><span>{spare.hums.length} hezitálás, {formatTime(saves({ hums: true }), false)}.</span></span></label>}
          {spare.retakes.count > 0 && <label className="check"><input type="checkbox" checked={choice.retakes} onChange={(e) => change({ retakes: e.target.checked })} /><span><strong>Ismételt mondatok</strong><span>{spare.retakes.count} mondatot többször is elmondtál, az utolsó változat marad: {formatTime(saves({ retakes: true }), false)}.</span></span></label>}
          <fieldset className="sizes">
            <legend>Finom gyorsítás, változatlan hangmagassággal</legend>
            {[1, ...GENTLE_SPEEDS.slice(0, 3)].map((speed) => <button type="button" key={speed} aria-pressed={choice.speed === speed} onClick={() => change({ speed })}>{speed === 1 ? 'Nem kell' : `${Math.round((speed - 1) * 100)}%`}</button>)}
          </fieldset>
          {list.length > 0 && (
            <section aria-labelledby="target-sentences">
              <h3 id="target-sentences">Elhagyható mondatok</h3>
              <p className="note">A visszatérő témaszavak alapján becsülöm, a tartalmat nem értem. Hallgasd meg, mielőtt kiveszed.</p>
              <MiniPlayer ref={player} clips={clips} sources={sources} time={now} onTime={(at) => {
                setNow(at);
                if (until !== null && at >= until) {
                  setUntil(null);
                  player.current?.pause();
                }
              }} />
              <ul className="spare">
                {list.map((s) => (
                  <li key={s.keys[0]}>
                    <button type="button" className="line-time" aria-label={`Lejátszás innen: ${formatTime(s.from, false)}`} onClick={() => play(s)}><Icon name="play" size={16} />{formatTime(s.from, false)}</button>
                    <label><input type="checkbox" checked={choice.sentences.has(s.keys[0])} onChange={(e) => {
                      const next = new Set(choice.sentences);
                      if (e.target.checked) next.add(s.keys[0]);
                      else next.delete(s.keys[0]);
                      change({ sentences: next });
                    }} /><span>{s.text}</span></label>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {!written && audible && (speechPossible()
            ? <WritingGate clips={clips} sources={sources} transcript={transcript} onWrite={onWrite} purpose="Hogy mondatokat is tudjak ajánlani," />
            : <p className="note">Elhagyható mondatokat csak gépen tudok ajánlani, mert ahhoz le kell írni a beszédet.</p>)}
          <div className="sheet-foot">
            <button type="button" className="btn accent big" disabled={cuts.length === 0 && choice.speed === 1} onClick={() => { onApply(cuts, choice.speed, after); dialog.current?.close(); }}><Icon name="split" />{cuts.length === 0 ? 'Gyorsítom' : 'Kivágom'}</button>
          </div>
        </>
      )}
    </dialog>
  );
}
