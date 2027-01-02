import { useEffect, useMemo, useState } from 'react';
import { chapterAt, chapterProblems, placeChapters, type Chapters } from '../model/chapters';
import { LONGEST_DESCRIPTION, composeDescription } from '../model/description';
import { formatTime } from '../model/format';
import { suggestChapters } from '../model/suggest';
import { mainSourceId, toSegments, totalDuration } from '../model/timeline';
import type { Title } from '../model/titles';
import { placeWords, toSentences } from '../model/transcript';
import { saveStanding, savedStanding } from '../project/settings';
import { speechPossible } from '../speech/manager';
import { toWrite } from '../speech/writer';
import { MiniPlayer } from './MiniPlayer';
import type { SaveProps } from './SaveDialog';
import { Icon } from './icons';
import { ScriptSection } from './ScriptSection';
import { LONGEST_TITLE } from './TryList';
import { WritingGate } from './Writing';

export function ChaptersTab({ clips, sources, time, covers, value, onChange, about, onAbout, headline, onHeadline, script, transcript, onWrite }: SaveProps & { value: Chapters; onChange: (value: Chapters, merge?: string) => void; about: string; onAbout: (text: string) => void; headline: string; onHeadline: (text: string) => void; /** A magyar felirat sorai, az átirathoz. */ script: readonly Title[] }) {
  const [now, setNow] = useState(time);
  const [copied, setCopied] = useState(false);
  const list = useMemo(() => placeChapters(value, clips), [value, clips]);
  const [standing, setStanding] = useState(savedStanding);
  const text = composeDescription(about, list, standing);
  const problems = list.length > 1 ? chapterProblems(list, totalDuration(clips)) : [];
  const taken = list.some(({ at }) => Math.abs(at - now) < 1);

  const change = (next: Chapters, merge?: string) => {
    setCopied(false);
    onChange(next, merge);
  };
  /** Javaslatot kért: amint megvan a szöveg, elkészül. */
  const [asking, setAsking] = useState(false);
  /** Az átirat kérte a leírást, nem a fejezetjavaslat. */
  const [scripting, setScripting] = useState(false);
  const [found, setFound] = useState<string | null>(null);
  const complete = useMemo(() => toWrite(toSegments(clips), sources, transcript).length === 0, [clips, sources, transcript]);
  /** Mivel kezdődik az egyes fejezetek szövege: segít címet adni. */
  const openings = useMemo(() => {
    const sentences = toSentences(placeWords(transcript, clips).filter(({ word }) => !word.hum));
    return list.map(({ at }) => sentences.find((s) => s[s.length - 1].at.to > at + 0.5)?.map(({ word }) => word.text).join(' ') ?? '');
  }, [transcript, clips, list]);
  const suggest = () => {
    setAsking(false);
    const ideas = suggestChapters(placeWords(transcript, clips), totalDuration(clips));
    if (ideas.length < 3) {
      setFound('Nem találtam elég témaváltást. Rövid vagy egy témáról szóló videónál ez előfordul.');
      return;
    }
    const [intro, ...items] = ideas;
    change({ intro: intro.title || 'Bevezető', items: items.flatMap(({ at, title }) => chapterAt(clips, at, title) ?? []) });
    setFound('Ott kezdtem új fejezetet, ahol megváltoznak a használt szavak. Ez nem mindig talál: nézd végig, és írd át a címeket.');
  };
  useEffect(() => { if (asking && complete) suggest(); }, [asking, complete]);
  const rename = (id: string | null, title: string) => change(id === null
    ? { ...value, intro: title }
    : { ...value, items: value.items.map((c) => (c.id === id ? { ...c, title } : c)) }, `fejezet ${id}`);
  const add = () => {
    const chapter = chapterAt(clips, now);
    if (chapter) change({ ...value, items: [...value.items, chapter] });
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      document.querySelector<HTMLTextAreaElement>('.chapter-text')?.select(); // kézzel még másolható
    }
  };

  return (
    <>
      <label className="field">
        <span>A videó címe</span>
        <input type="text" value={headline} maxLength={LONGEST_TITLE} placeholder="A Bélyegkép fülön megnézheted, hogy mutat a listában" onChange={(e) => onHeadline(e.target.value)} />
      </label>
      <label className="field">
        <span>Miről szól a videó?</span>
        <textarea rows={3} value={about} maxLength={LONGEST_DESCRIPTION} placeholder="Az első két sor látszik a videó alatt, ezért ide írd a lényeget." onChange={(e) => { setCopied(false); onAbout(e.target.value); }} />
      </label>
      <h3>Fejezetek</h3>
      <MiniPlayer clips={clips} sources={sources} time={now} covers={covers} onTime={setNow} />
      <button type="button" className="choice" disabled={taken} onClick={add}><Icon name="plus" size={20} />Új fejezet itt: {formatTime(now, false)}</button>
      {(speechPossible() || transcript.words.length > 0) && (
        asking && !complete ? (
          <section className="captions" aria-label="Javaslatok">
            <WritingGate clips={clips} sources={sources} transcript={transcript} onWrite={onWrite} purpose="Hogy fejezeteket javasoljak," />
          </section>
        ) : <button type="button" className="choice" onClick={() => { setScripting(false); if (complete) suggest(); else setAsking(true); }}><Icon name="idea" size={20} />{value.items.length > 0 ? 'Javaslat a mostaniak helyett' : 'Javasolj fejezeteket'}</button>
      )}
      {found !== null && <p className="note" aria-live="polite">{found}</p>}
      <ul className="chapters">
        {list.map(({ id, at, title }, i) => (
          <li key={id ?? 'intro'}>
            <span className="mini-time">{formatTime(at, false)}</span>
            <input type="text" value={title} maxLength={90} aria-label={`${i + 1}. fejezet címe`} placeholder={`${i + 1}. rész`}
              autoFocus={id !== null && title === ''} onChange={(e) => rename(id, e.target.value)} />
            {id === null ? <span className="icon-gap" /> : (
              <button type="button" className="icon-btn" aria-label={`${formatTime(at, false)} fejezet törlése`}
                onClick={() => change({ ...value, items: value.items.filter((c) => c.id !== id) })}><Icon name="trash" /></button>
            )}
            {openings[i] && <p>„{openings[i]}”</p>}
          </li>
        ))}
      </ul>
      {value.items.length > 0 && (
        <label className="check">
          <input type="checkbox" checked={!!value.shown} onChange={(e) => change({ ...value, shown: e.target.checked })} />
          <span><strong>A fejezetcím a képen is jelenjen meg</strong><span>Minden fejezet elején 3,5 másodpercre, névtáblaként. A bevezető címe nem.</span></span>
        </label>
      )}
      <ScriptSection clips={clips} sources={sources} transcript={transcript} onWrite={onWrite} subtitles={script} chapters={list} name={sources.get(mainSourceId(clips))!.name} asking={scripting} onAsk={() => { setAsking(false); setScripting(true); }} />
      <label className="field">
        <span>Minden videónál ugyanaz</span>
        <textarea rows={3} value={standing} maxLength={LONGEST_DESCRIPTION} placeholder="Linkek, elérhetőség, felszerelés… Egyszer kell beírni, a program megjegyzi." onChange={(e) => { setCopied(false); setStanding(e.target.value); saveStanding(e.target.value); }} />
      </label>
      <label className="field">
        <span>Így fog kinézni</span>
        <textarea className="chapter-text" readOnly rows={Math.min(10, Math.max(3, text.split('\n').length))} value={text} aria-label="A kész leírás" />
      </label>
      <div className="sheet-foot">
        {problems.length > 0
          ? <p className="note">A fejezeteket a YouTube még nem fogadná el. {problems.join(' ')}</p>
          : <p className="note">{text.length > LONGEST_DESCRIPTION ? `A YouTube legfeljebb ${LONGEST_DESCRIPTION} karaktert enged, ez ${text.length}.` : 'Másold a videó leírásába. A fejezeteket a YouTube magától felismeri.'}</p>}
        <button type="button" className="btn primary big" disabled={!text} onClick={copy}><Icon name={copied ? 'check' : 'copy'} />{copied ? 'Kimásolva' : 'Leírás másolása'}</button>
      </div>
    </>
  );
}
