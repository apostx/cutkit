import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Enhance } from '../audio/enhance';
import { placeSound, speechOnly } from '../audio/pcm';
import { silencesToCut, type Range } from '../audio/silence';
import { detectSilences, type Silences } from '../export/client';
import { formatTime } from '../model/format';
import { toSegments, totalDuration } from '../model/timeline';
import { findFillers, placeWords, wordCuts, type Transcript } from '../model/transcript';
import type { Clip, Segment, Source } from '../model/types';
import { savedEnhance } from '../project/settings';
import { speechPossible } from '../speech/manager';
import { toWrite } from '../speech/writer';
import { Icon } from './icons';
import { WritingGate, useWriting } from './Writing';

interface Props {
  clips: readonly Clip[];
  sources: Map<string, Source>;
  transcript: Transcript;
  onWrite: (segments: Segment[]) => void;
  /** `summary`: mi történt, egy mondatban. */
  onTidy: (ranges: Range[], enhance: Enhance, summary: string) => void;
  onClose: () => void;
}

/** Ennél hosszabb szünetet veszünk ki. */
const PAUSE = 1;

/** Az egymást fedő vagy összeérő részek egybe. */
function union(ranges: readonly Range[]): Range[] {
  const out: Range[] = [];
  for (const { from, to } of [...ranges].sort((a, b) => a.from - b.from)) {
    const last = out[out.length - 1];
    if (last && from <= last.to + 0.02) last.to = Math.max(last.to, to);
    else out.push({ from, to });
  }
  return out;
}

/** Rendbetétel egy gombbal: szünetek, hezitálás, hangerő, zaj. Előbb megmutatja, mit talált, és bármelyik kihagyható. */
export function TidyDialog({ clips, sources, transcript, onWrite, onTidy, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [found, setFound] = useState<Silences | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [want, setWant] = useState({ silence: true, hums: true, level: true, denoise: savedEnhance().denoise });
  const total = totalDuration(clips);
  const writing = useWriting().name === 'writing';

  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => {
    const abort = new AbortController();
    detectSilences(placeSound(speechOnly(toSegments(clips))), sources, abort.signal, setProgress)
      .then((result) => {
        setFound(result);
        if (result.noisy) setWant((old) => ({ ...old, denoise: true }));
      })
      .catch((problem) => { if (!abort.signal.aborted) setError((problem as Error).message); });
    return () => abort.abort();
  }, [clips, sources]);

  const pauses = useMemo(() => silencesToCut(found?.silences ?? [], PAUSE, total), [found, total]);
  const written = useMemo(() => toWrite(toSegments(clips), sources, transcript).length === 0 && transcript.heard.length > 0, [clips, sources, transcript]);
  const hums = useMemo(() => {
    const placed = placeWords(transcript, clips);
    const keys = new Set(findFillers(placed).filter(({ hum }) => hum).flatMap((f) => f.keys));
    return { count: keys.size, cuts: wordCuts(placed, keys, clips) };
  }, [transcript, clips]);
  /** Telefonon nem lehet leírni a beszédet, de a gépről áthozott szöveg ott is jó. */
  const canHear = written || speechPossible();
  const ranges = useMemo(() => union([...(want.silence ? pauses : []), ...(want.hums ? hums.cuts : [])]), [want, pauses, hums]);
  const saved = ranges.reduce((sum, { from, to }) => sum + to - from, 0);
  const nothing = ranges.length === 0 && !want.level && !want.denoise;

  const row = (key: keyof typeof want, name: string, about: ReactNode, disabled = false) => (
    <label className="check">
      <input type="checkbox" checked={want[key] && !disabled} disabled={disabled} onChange={(e) => setWant({ ...want, [key]: e.target.checked })} />
      <span><strong>{name}</strong><span>{about}</span></span>
    </label>
  );
  const apply = () => {
    const parts = [
      want.silence && pauses.length > 0 && `${pauses.length} szünet`,
      want.hums && hums.count > 0 && `${hums.count} „ööö”`,
    ].filter(Boolean).join(' és ');
    const sound = want.level || want.denoise;
    onTidy(ranges, { level: want.level, denoise: want.denoise, ...(want.denoise && savedEnhance().strong && { strong: true }), ...(savedEnhance().voice && { voice: true }) },
      `${parts ? `Kivettem: ${parts}, ${formatTime(saved)} lett rövidebb; visszavonható. ` : ''}${sound ? 'A hangot mentéskor javítom.' : ''}`.trim());
    dialog.current?.close();
  };

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="tidy-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="tidy-title">Rendbetétel</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      {error ? <p className="error" role="alert">{error}</p> : !found ? (
        <>
          <p className="note">Meghallgatom a videót, és megnézem, mit lehet rajta javítani…</p>
          <progress max={1} value={progress} aria-label="Keresés állapota" />
        </>
      ) : (
        <>
          <p className="note">Ezt találtam. Vedd ki a pipát, amihez nem szeretnéd, hogy hozzányúljak.</p>
          {row('silence', 'Hosszú szünetek kivétele', pauses.length > 0 ? `${pauses.length} szünet hosszabb 1 másodpercnél.` : 'Nincs 1 másodpercnél hosszabb szünet.', pauses.length === 0)}
          {canHear && row('hums', 'Az „ööö”-k kivétele', !written ? 'Ehhez előbb le kell írnom a beszédet; lent kérheted.' : hums.count > 0 ? `${hums.count} hezitálás.` : 'Nem találtam hezitálást.', !written || hums.count === 0)}
          {row('level', 'Egyenletes hangerő', 'A halk részeket felhozza, a YouTube-on megszokott szintre.')}
          {row('denoise', 'Háttérzaj csökkentése', found.noisy ? 'Háttérzajt hallok a beszéd alatt, ezt ajánlom.' : 'Nem hallok zavaró zajt, nem muszáj.')}
          {canHear && !written && (
            <details className="transfer" open={writing}>
              <summary>Az „ööö”-ket is keresd meg</summary>
              <WritingGate clips={clips} sources={sources} transcript={transcript} onWrite={onWrite} purpose="Ehhez" />
            </details>
          )}
          {ranges.length > 0 && (
            <div className="outcome" aria-live="polite">
              <p><strong>{formatTime(total, false)}</strong><Icon name="right" size={26} /><strong>{formatTime(total - saved, false)}</strong></p>
            </div>
          )}
          <button type="button" className="btn accent big" disabled={nothing} onClick={apply}><Icon name="wand" />Rendbe teszem</button>
        </>
      )}
    </dialog>
  );
}
