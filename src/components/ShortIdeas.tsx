import { useMemo, useState } from 'react';
import { formatTime } from '../model/format';
import { suggestShorts, type ShortIdea } from '../model/suggest';
import { toSegments } from '../model/timeline';
import { placeWords, type Transcript } from '../model/transcript';
import type { Clip, Segment, Source } from '../model/types';
import { toWrite } from '../speech/writer';
import { Icon } from './icons';
import { WritingGate } from './Writing';

interface Props {
  clips: readonly Clip[];
  sources: Map<string, Source>;
  transcript: Transcript;
  onWrite: (segments: Segment[]) => void;
  onPick: (idea: ShortIdea) => void;
}

/** Shortsnak való részletek a szöveg alapján. */
export function ShortIdeas({ clips, sources, transcript, onWrite, onPick }: Props) {
  const [open, setOpen] = useState(false);
  const complete = useMemo(() => toWrite(toSegments(clips), sources, transcript).length === 0, [clips, sources, transcript]);
  const ideas = useMemo(() => (open && complete ? suggestShorts(placeWords(transcript, clips)) : []), [open, complete, transcript, clips]);
  if (!open) return <button type="button" className="choice" onClick={() => setOpen(true)}><Icon name="idea" size={20} />Javasolj részleteket</button>;
  return (
    <section className="captions" aria-label="Javaslatok">
      <h3>Javasolt részletek</h3>
      {!complete ? <WritingGate clips={clips} sources={sources} transcript={transcript} onWrite={onWrite} purpose="Hogy javasolni tudjak," />
        : ideas.length === 0 ? <p className="note">Nem találtam 15 másodpercnél hosszabb, magában is érthető részt.</p> : (
          <>
            <p className="note">A mondatok és a beszéd tempója alapján választottam, a tartalmat nem értem. Nézd meg, melyik áll meg magában.</p>
            <ol className="ideas">
              {ideas.map((idea) => (
                <li key={idea.from}>
                  <button type="button" onClick={() => onPick(idea)}>
                    <strong>{formatTime(idea.from, false)} – {formatTime(idea.to, false)}<span>{idea.why}</span></strong>
                    <span>{idea.text}</span>
                  </button>
                </li>
              ))}
            </ol>
          </>
        )}
    </section>
  );
}
