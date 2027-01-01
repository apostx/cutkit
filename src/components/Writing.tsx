import { useSyncExternalStore } from 'react';
import { formatRemaining, formatTime } from '../model/format';
import { toSegments, totalDuration } from '../model/timeline';
import type { Transcript } from '../model/transcript';
import type { Clip, Segment, Source } from '../model/types';
import { speechPossible } from '../speech/manager';
import { cancelWriting, subscribeWriting, toWrite, writingStatus } from '../speech/writer';
import { Icon } from './icons';
import { SpeechGate, useSpeech } from './SpeechModule';

export const useWriting = () => useSyncExternalStore(subscribeWriting, writingStatus);

/** Ennyi másodperc beszédet ír le a program másodpercenként; óvatos becslés. */
const PACE = 1.5;

export function WritingProgress() {
  const status = useWriting();
  if (status.name !== 'writing') return null;
  return (
    <>
      <p className="note" aria-live="polite">
        {status.ratio === 0 ? 'Elindítom a beszédfelismerőt, és meghallgatom a hangot…' : `Leírom, mi hangzik el: ${Math.floor(status.ratio * 100)}%${status.left !== null ? `, még ${formatRemaining(status.left)}` : ''}.`}
        {' '}Közben bezárhatod ezt az ablakot.
      </p>
      <progress max={1} value={status.ratio || undefined} aria-label="Leírás állapota" />
      <button type="button" className="choice" onClick={cancelWriting}>Mégse</button>
    </>
  );
}

interface Props {
  clips: readonly Clip[];
  sources: Map<string, Source>;
  transcript: Transcript;
  onWrite: (segments: Segment[]) => void;
  /** Mire kell a szöveg: „Ehhez…” után áll. */
  purpose: string;
}

/** Ahol egy funkcióhoz a teljes videó szövege kell: innen indítható a leírás. Ha minden megvan, nem foglal helyet. */
export function WritingGate({ clips, sources, transcript, onWrite, purpose }: Props) {
  const ready = useSpeech().name === 'ready';
  const status = useWriting();
  const missing = toWrite(toSegments(clips), sources, transcript);
  if (status.name === 'writing') return <WritingProgress />;
  if (missing.length === 0) return null;
  const length = totalDuration(missing.map((s, i) => ({ ...s, id: `${i}` })));
  const some = transcript.words.length > 0;
  if (!speechPossible()) {
    return <p className="note">{some ? 'Egy részhez még nincs szöveg.' : `${purpose} a program leírja, mit mondasz.`} Ez csak gépen megy, mert telefonon nem fér el a memóriában.</p>;
  }
  return (
    <>
      <p className="note">
        {some ? `${formatTime(length, false)} hosszú részt még nem írtam le.` : `${purpose} előbb leírom, mit mondasz. A hangod nem megy sehová.`}
        {' '}Ez {formatRemaining(Math.max(10, length / PACE))}.
      </p>
      <button type="button" className={some ? 'choice' : 'btn primary big'} disabled={!ready} onClick={() => onWrite(missing)}><Icon name="captions" size={20} />{some ? 'A többit is leírom' : 'Leírom a videót'}</button>
      <SpeechGate />
      {status.name === 'failed' && <p className="error" role="alert">{status.message}</p>}
    </>
  );
}

/** Kis jelzés a fejlécben, amíg a leírás a háttérben megy. */
export function WritingPill({ onOpen }: { onOpen: () => void }) {
  const status = useWriting();
  if (status.name !== 'writing') return null;
  return (
    <button type="button" className="pill" onClick={onOpen} title="Leírom, mit mondasz">
      <Icon name="captions" size={18} />{Math.floor(status.ratio * 100)}%
      <span className="pill-bar" style={{ width: `${status.ratio * 100}%` }} />
    </button>
  );
}
