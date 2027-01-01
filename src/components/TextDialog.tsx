import { memo, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { formatTime } from '../model/format';
import { findText } from '../model/find';
import { findFillers, placeWords, toSentences, wordCuts, wordRanges, type PlacedWord, type Transcript } from '../model/transcript';
import type { Range } from '../audio/silence';
import type { Clip, Segment, Source } from '../model/types';
import { SURE } from '../speech/lines';
import { Icon } from './icons';
import { MiniPlayer, type MiniPlayerHandle } from './MiniPlayer';
import { SpeechInfo } from './SpeechModule';
import { WritingGate } from './Writing';

interface Props {
  clips: readonly Clip[];
  sources: Map<string, Source>;
  time: number;
  transcript: Transcript;
  onWrite: (segments: Segment[]) => void;
  onCut: (ranges: Range[]) => void;
  /** Sípszó kerül a megadott részek helyére. */
  onBeep: (ranges: Range[]) => void;
  onClose: () => void;
}

interface LineProps {
  sentence: PlacedWord[];
  /** Az áthúzott szavak ebből a mondatból, szóközzel elválasztva; egyszerű szöveg, hogy csak a változó sor rajzolódjon újra. */
  marked: string;
  spoken: string | null;
  /** A keresett szavak; a `here` az, amelyiknél épp tart. */
  hits: string;
  here: string;
  onSeek: (time: number) => void;
  onMark: (keys: string[], on: boolean) => void;
}

const SentenceLine = memo(function SentenceLine({ sentence, marked, spoken, hits, here, onSeek, onMark }: LineProps) {
  const [keys, found, at] = [marked, hits, here].map((list) => new Set(list.split('|')));
  const all = sentence.every(({ key }) => keys.has(key));
  const from = sentence[0].at.from;
  return (
    <li className={all ? 'struck' : ''}>
      <button type="button" className="line-time" aria-label={`Lejátszás innen: ${formatTime(from)}`} onClick={() => onSeek(from)}>{formatTime(from, false)}</button>
      <p>
        {sentence.map(({ key, word }) => (
          <span key={key} data-key={key} className={`${keys.has(key) ? 'struck' : ''}${key === spoken ? ' now' : ''}${at.has(key) ? ' here' : found.has(key) ? ' found' : ''}${word.hum ? ' hum' : word.sure < SURE ? ' unsure' : ''}`}>{word.text} </span>
        ))}
      </p>
      <button type="button" className="icon-btn" aria-pressed={all} aria-label={`${all ? 'Mégis kell' : 'Mondat áthúzása'}: ${sentence.map(({ word }) => word.text).join(' ').slice(0, 60)}`}
        onClick={() => onMark(sentence.map(({ key }) => key), !all)}><Icon name={all ? 'undo' : 'trash'} size={20} /></button>
    </li>
  );
});

const pick = (sentence: readonly PlacedWord[], keys: readonly string[]) => sentence.filter(({ key }) => keys.includes(key)).map(({ key }) => key).join('|');

/** Vágás a leírt szövegből: amit áthúzol, az a videóból is kikerül. */
export function TextDialog({ clips, sources, time, transcript, onWrite, onCut, onBeep, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const player = useRef<MiniPlayerHandle>(null);
  const [now, setNow] = useState(time);
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => dialog.current?.showModal(), []);

  const placed = useMemo(() => placeWords(transcript, clips), [transcript, clips]);
  const sentences = useMemo(() => toSentences(placed), [placed]);
  const fillers = useMemo(() => findFillers(placed), [placed]);
  const cuts = useMemo(() => wordCuts(placed, marked, clips), [placed, marked, clips]);
  const saved = cuts.reduce((sum, { from, to }) => sum + to - from, 0);
  const spoken = useMemo(() => placed.find(({ at }) => now >= at.from && now < at.to)?.key ?? null, [placed, now]);

  const [query, setQuery] = useState('');
  const [hit, setHit] = useState(0);
  const hits = useMemo(() => findText(placed, query), [placed, query]);
  const list = useRef<HTMLOListElement>(null);
  /** A `n`. találathoz ugrik a szövegben és a videóban is. */
  const show = (found: readonly string[][], n: number) => {
    const at = (n + found.length) % found.length;
    setHit(at);
    const first = placed.find(({ key }) => key === found[at][0])!;
    player.current?.seek(Math.max(0, first.at.from - 0.05));
    list.current?.querySelector(`[data-key="${found[at][0]}"]`)?.scrollIntoView({ block: 'center' });
  };
  const search = (text: string) => {
    setQuery(text);
    const found = findText(placed, text);
    setHit(0);
    if (found.length > 0) show(found, 0);
  };

  const mark = useRef((keys: string[], on: boolean) => setMarked((old) => {
    const next = new Set(old);
    keys.forEach((key) => (on ? next.add(key) : next.delete(key)));
    return next;
  })).current;
  const play = useRef((at: number) => {
    player.current?.seek(at);
    player.current?.play();
  }).current;
  /** Lejátszás közben az áthúzott részt átugorjuk: így fog szólni. */
  const playing = useRef(false);
  const follow = (at: number) => {
    const cut = playing.current ? cuts.find((c) => at >= c.from && at < c.to - 0.05) : undefined;
    if (cut) player.current?.jump(cut.to);
    else setNow(at);
  };

  /** Egérrel végighúzva több szó is áthúzható; érintésnél a húzás görget, ott koppintani kell. */
  const painting = useRef<boolean | null>(null);
  const touch = useRef(false);
  const keyAt = (event: PointerEvent) => (event.target as HTMLElement).dataset.key;
  const press = (event: PointerEvent) => {
    const key = keyAt(event);
    touch.current = event.pointerType !== 'mouse';
    if (!key || touch.current || event.button !== 0) return;
    event.preventDefault();
    painting.current = !marked.has(key);
    mark([key], painting.current);
  };
  const paint = (event: PointerEvent) => {
    const key = keyAt(event);
    if (key && painting.current !== null && event.buttons === 1) mark([key], painting.current);
  };

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="text-title" onClose={onClose} onPointerUp={() => { painting.current = null; }}>
      <div className="sheet-head">
        <h2 id="text-title">Vágás szövegből</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      {placed.length > 0 && (
        <>
          <MiniPlayer ref={player} clips={clips} sources={sources} time={now} onTime={follow} onPlaying={(value) => { playing.current = value; }} />
          <p className="note">Koppints arra a szóra, ami nem kell, vagy húzd át az egész mondatot a kukával. Lejátszva már az áthúzott részek nélkül hallod: mondat közepéről kivett szónál mindig hallgasd meg, mert ott nem mindig tiszta a vágás.</p>
          {fillers.length > 0 && (
            <fieldset className="fillers">
              <legend>Töltelékszavak</legend>
              {fillers.map(({ name, hum, keys }) => {
                const on = keys.every((key) => marked.has(key));
                return <button type="button" key={name} aria-pressed={on} onClick={() => mark([...keys], !on)}>{hum ? 'ööö (hezitálás)' : name}<span>{keys.length}</span></button>;
              })}
            </fieldset>
          )}
          <div className="search" role="search">
            <input type="search" value={query} placeholder="Keresés: mikor mondtam, hogy…" aria-label="Keresés a szövegben" onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && hits.length > 0) show(hits, hit + (e.shiftKey ? -1 : 1)); }} />
            {query.trim() && <span aria-live="polite">{hits.length === 0 ? 'Nincs ilyen' : `${hit + 1} / ${hits.length}`}</span>}
            {hits.length > 1 && <><button type="button" className="icon-btn" aria-label="Előző találat" onClick={() => show(hits, hit - 1)}><Icon name="stepBack" /></button>
              <button type="button" className="icon-btn" aria-label="Következő találat" onClick={() => show(hits, hit + 1)}><Icon name="stepForward" /></button></>}
          </div>
          <ol className="text-lines" ref={list} onPointerDown={press} onPointerOver={paint}
            onClick={(event) => {
              const { key } = (event.target as HTMLElement).dataset;
              if (key && touch.current) mark([key], !marked.has(key));
            }}>
            {sentences.map((sentence) => (
              <SentenceLine key={sentence[0].key} sentence={sentence} onSeek={play} onMark={mark}
                marked={sentence.filter(({ key }) => marked.has(key)).map(({ key }) => key).join('|')}
                hits={pick(sentence, hits.flat())} here={pick(sentence, hits[hit] ?? [])}
                spoken={sentence.some(({ key }) => key === spoken) ? spoken : null} />
            ))}
          </ol>
        </>
      )}
      <WritingGate clips={clips} sources={sources} transcript={transcript} onWrite={onWrite} purpose="Hogy szövegből vághass," />
      {placed.length === 0 && transcript.heard.length > 0 && <p className="note">Nem hallottam beszédet a videóban.</p>}
      <SpeechInfo />
      {placed.length > 0 && (
        <div className="sheet-foot">
          <p className="note" aria-live="polite">{cuts.length === 0 ? 'Még nem húztál át semmit.' : `${cuts.length} részt veszek ki, a videó ${formatTime(saved)} rövidebb lesz. Egy lépésben visszavonható.`}</p>
          <div className="title-actions">
            <button type="button" className="btn big" disabled={marked.size === 0} title="A megjelölt szavak helyén sípszó szól, a kép marad" onClick={() => { onBeep(wordRanges(placed, marked)); dialog.current?.close(); }}><Icon name="beep" />Kisípolom</button>
            <button type="button" className="btn accent big" disabled={cuts.length === 0} onClick={() => { onCut(cuts); dialog.current?.close(); }}><Icon name="split" />Kivágom</button>
          </div>
        </div>
      )}
    </dialog>
  );
}
