import { useEffect, useRef, useState } from 'react';
import { TITLE_COLORS, type CaptionStyle, type PlacedTitle } from '../model/titles';
import type { Segment } from '../model/types';
import { SpeechGate, SpeechInfo, useSpeech } from './SpeechModule';
import { WritingProgress, useWriting } from './Writing';
import { CaptionLines } from './CaptionLines';
import { Icon } from './icons';

interface Props {
  /** A részlet azon szakaszai, amiket még nem írtunk le. */
  missing: Segment[];
  onWrite: (segments: Segment[]) => void;
  /** A részletre eső sorok, a kész videó idejében; az éppen kiürítettek is. */
  lines: PlacedTitle[];
  time: number;
  /** A leírt szövegből feliratsorok; hamis, ha nem volt benne beszéd. */
  onLines: () => boolean;
  onText: (id: string, text: string) => void;
  onClear: () => void;
  onSeek: (time: number) => void;
  spokenColor: string | null;
  onSpokenColor: (color: string | null) => void;
  captionStyle: CaptionStyle;
  onCaptionStyle: (style: CaptionStyle) => void;
}

const STYLES: [CaptionStyle, string][] = [['plain', 'Egyszerű'], ['pop', 'Felpattanó'], ['box', 'Dobozos'], ['band', 'Sávos']];
const SPOKEN_COLORS = TITLE_COLORS.filter(([color]) => color !== '#ffffff');

export function CaptionPanel({ missing, onWrite, lines, time, onLines, onText, onClear, onSeek, spokenColor, onSpokenColor, captionStyle, onCaptionStyle }: Props) {
  const ready = useSpeech().name === 'ready';
  const writing = useWriting();
  const [silent, setSilent] = useState(false);
  /** Feliratot kért: amint megvan a szöveg, elkészül. */
  const [wanted, setWanted] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  /** Most készült el: odagörgetünk, mert a lista a gomb helyén, a lap alján jelenik meg. */
  const fresh = useRef(false);

  const write = () => {
    setSilent(false);
    setWanted(true);
    if (missing.length > 0) onWrite(missing);
  };
  const busy = writing.name === 'writing';
  useEffect(() => {
    if (!wanted || busy) return;
    setWanted(false);
    if (missing.length > 0) return; // megszakították, vagy hiba volt
    fresh.current = onLines();
    setSilent(!fresh.current);
  }, [wanted, busy]);
  useEffect(() => {
    if (!fresh.current || !list.current) return;
    fresh.current = false;
    list.current.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [lines]);

  const doubtful = lines.filter(({ title }) => title.unsure).length;
  return (
    <section className="captions" aria-label="Felirat">
      <h3>Felirat</h3>
      {writing.name === 'failed' && <p className="error" role="alert">{writing.message}</p>}
      {busy ? <WritingProgress /> : lines.length === 0 ? (
        <>
          <p className="note">
            {silent ? 'Ebben a részletben nem hallottam beszédet.' : 'Leírom, mit mondasz, és a szöveg a képre kerül. Utána át kell nézned: nagyjából minden hatodik szó hibás.'}
          </p>
          <button type="button" className="choice" disabled={!ready && missing.length > 0} onClick={write}><Icon name="captions" size={20} />Felirat készítése</button>
          {missing.length > 0 && <SpeechGate />}
        </>
      ) : (
        <>
          <p className="note">
            {doubtful > 0 ? `Javítsd ki, ami hibás. ${doubtful} sort sárgával megjelöltem, ott a legvalószínűbb a hiba, de a többit is olvasd el.` : 'Javítsd ki, ami hibás. Az üresen hagyott sor nem jelenik meg.'}
          </p>
          <CaptionLines ref={list} lines={lines} time={time} onSeek={onSeek} onText={onText} />
          <fieldset className="sizes">
            <legend>Stílus</legend>
            {STYLES.map(([id, label]) => <button type="button" key={id} aria-pressed={captionStyle === id} onClick={() => onCaptionStyle(id)}>{label}</button>)}
          </fieldset>
          {(captionStyle === 'plain' || captionStyle === 'pop') && <label className="check">
            <input type="checkbox" checked={spokenColor !== null} onChange={(e) => onSpokenColor(e.target.checked ? SPOKEN_COLORS[0][0] : null)} />
            <span>Az épp kimondott szó kiemelése</span>
          </label>}
          {(spokenColor !== null || captionStyle === 'box' || captionStyle === 'band') && (
            <fieldset className="swatches">
              <legend>{captionStyle === 'box' ? 'A doboz színe' : captionStyle === 'band' ? 'A sáv színe' : 'A kiemelés színe'}</legend>
              {SPOKEN_COLORS.map(([color, name]) => (
                <button type="button" key={color} aria-label={name} aria-pressed={color === (spokenColor ?? SPOKEN_COLORS[0][0])} style={{ background: color }} onClick={() => onSpokenColor(color)} />
              ))}
            </fieldset>
          )}
          <div className="caption-tools">
            <button type="button" className="choice" disabled={!ready && missing.length > 0} onClick={write}>Újrakezdem</button>
            <button type="button" className="choice" onClick={onClear}><Icon name="trash" size={18} />Felirat törlése</button>
          </div>
        </>
      )}
      <SpeechInfo />
    </section>
  );
}
