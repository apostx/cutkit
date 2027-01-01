import { useEffect, useMemo, useRef, useState } from 'react';
import type { MusicTrack } from '../export/audio';
import type { PlacedSound } from '../model/sounds';
import { toSrt } from '../model/srt';
import { toSegments, totalDuration } from '../model/timeline';
import { captionsFrom, placeDrafts, placeTitles, type Title } from '../model/titles';
import { placeWords, type Transcript } from '../model/transcript';
import type { Clip, Segment, Source } from '../model/types';
import { LONG_LINES, toLines } from '../speech/lines';
import { toWrite } from '../speech/writer';
import { CaptionLines } from './CaptionLines';
import { TranslatedSubtitles } from './TranslatedSubtitles';
import { Icon } from './icons';
import { MiniPlayer, type MiniPlayerHandle } from './MiniPlayer';
import { SpeechInfo } from './SpeechModule';
import { WritingGate } from './Writing';

interface Props {
  clips: readonly Clip[];
  sources: Map<string, Source>;
  time: number;
  /** A letöltött fájl neve, kiterjesztés nélkül. */
  name: string;
  transcript: Transcript;
  onWrite: (segments: Segment[]) => void;
  lines: readonly Title[];
  onLines: (change: (old: Title[]) => Title[], merge?: string) => void;
  music: MusicTrack | null;
  sounds: readonly PlacedSound[];
  /** Az angol változat sorai. */
  english: readonly Title[];
  onEnglish: Props['onLines'];
  /** A német változat sorai; az angolból készül. */
  german: readonly Title[];
  onGerman: Props['onLines'];
  /** Rákerül a képre is. */
  shown: boolean;
  onShown: (shown: boolean) => void;
  onClose: () => void;
}

/** Felirat a teljes videóhoz: fájlként a YouTube-hoz, vagy a képre írva. */
export function SubtitleDialog({ clips, sources, time, name, transcript, onWrite, lines, onLines, english, onEnglish, german, onGerman, music, sounds, shown, onShown, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const player = useRef<MiniPlayerHandle>(null);
  const [now, setNow] = useState(time);
  const [language, setLanguage] = useState<'hu' | 'en' | 'de'>('hu');
  useEffect(() => dialog.current?.showModal(), []);

  const complete = useMemo(() => toWrite(toSegments(clips), sources, transcript).length === 0, [clips, sources, transcript]);
  const drafts = useMemo(() => placeDrafts(lines, clips), [lines, clips]);
  const translated = drafts.length > 0 && language !== 'hu';
  const englishDrafts = useMemo(() => placeDrafts(english, clips), [english, clips]);
  const doubtful = drafts.filter(({ title }) => title.unsure).length;
  const words = useMemo(() => placeWords(transcript, clips).filter(({ word }) => !word.hum), [transcript, clips]);

  const make = () => {
    const found = toLines(words.map(({ at, word }) => ({ ...word, ...at })), totalDuration(clips), LONG_LINES);
    onLines(() => captionsFrom(found, clips, 0, 'subtitle'));
  };
  const download = (list: readonly Title[], end = '') => {
    const url = URL.createObjectURL(new Blob([toSrt(placeTitles(list, clips))], { type: 'application/x-subrip' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: `${name}${end}.srt` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="subtitle-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="subtitle-title">Felirat</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      {drafts.length > 0 && (
        <>
          <MiniPlayer ref={player} clips={clips} sources={sources} time={now} onTime={setNow} />
          <fieldset className="sizes">
            <legend>Nyelv</legend>
            <button type="button" aria-pressed={language === 'hu'} onClick={() => setLanguage('hu')}>Magyar</button>
            <button type="button" aria-pressed={language === 'en'} onClick={() => setLanguage('en')}>Angol</button>
            <button type="button" aria-pressed={language === 'de'} onClick={() => setLanguage('de')}>Német</button>
          </fieldset>
        </>
      )}
      {translated && language === 'de' ? (englishDrafts.length === 0 && german.length === 0 ? (
        <>
          <p className="note">A német felirat az angolból készül, mert ahhoz van jó, ingyenes fordító. Előbb fordítsd le angolra, és olvasd át.</p>
          <button type="button" className="btn primary big" onClick={() => setLanguage('en')}>Az angolhoz</button>
        </>
      ) : (
        <TranslatedSubtitles key="de" language="de" clips={clips} original={englishDrafts} lines={german} onLines={onGerman} time={now} onSeek={(at) => player.current?.seek(at)} onDownload={(list) => download(list, '-de')} />
      )) : translated ? (
        <TranslatedSubtitles key="en" language="en" clips={clips} original={drafts} lines={english} onLines={onEnglish} time={now} onSeek={(at) => player.current?.seek(at)} onDownload={(list) => download(list, '-en')} sound={{ sources, music, sounds, name }} />
      ) : drafts.length > 0 && (
        <>
          <p className="note">
            {doubtful > 0 ? `Javítsd ki, ami hibás. ${doubtful} sort sárgával megjelöltem, ott a legvalószínűbb a hiba, de a többit is olvasd el.` : 'Javítsd ki, ami hibás. Az üresen hagyott sor nem jelenik meg.'}
          </p>
          <CaptionLines lines={drafts} time={now} onSeek={(at) => player.current?.seek(at)}
            onText={(id, text) => onLines((old) => old.map((line) => (line.id === id ? { ...line, text, unsure: false } : line)), `felirat ${id}`)} />
        </>
      )}
      {!translated && <WritingGate clips={clips} sources={sources} transcript={transcript} onWrite={onWrite} purpose="A felirathoz" />}
      {drafts.length === 0 && complete && (words.length === 0 ? <p className="note">Nem hallottam beszédet a videóban.</p> : (
        <>
          <p className="note">A szöveg megvan. Sorokra tördelem, utána át kell nézned: nagyjából minden hatodik szó hibás lehet.</p>
          <button type="button" className="btn primary big" onClick={make}><Icon name="captions" size={20} />Felirat készítése</button>
        </>
      ))}
      {!translated && <SpeechInfo />}
      {drafts.length > 0 && !translated && (
        <div className="sheet-foot">
          <label className="check">
            <input type="checkbox" checked={shown} onChange={(e) => onShown(e.target.checked)} />
            <span><strong>A képre is kerüljön rá</strong><span>Ettől a mentés tovább tart. YouTube-ra elég a feliratfájl, azt ki is lehet kapcsolni.</span></span>
          </label>
          <button type="button" className="btn primary big" onClick={() => download(lines)}><Icon name="save" />Feliratfájl letöltése (SRT)</button>
          <p className="note">A YouTube Studióban a videó Feliratok menüjében töltheted fel.</p>
          <div className="caption-tools">
            <button type="button" className="choice" disabled={!complete} onClick={make}>Újrakezdem</button>
            <button type="button" className="choice" onClick={() => { onLines(() => []); onShown(false); }}><Icon name="trash" size={18} />Felirat törlése</button>
          </div>
        </div>
      )}
    </dialog>
  );
}
