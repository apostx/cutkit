import { useMemo, useState } from 'react';
import { scriptOf, spokenLines } from '../model/script';
import { asHashtag, suggestTags } from '../model/suggest';
import { placeTitles, type Title } from '../model/titles';
import { placeWords, type Transcript } from '../model/transcript';
import type { Clip, Segment, Source } from '../model/types';
import { speechPossible } from '../speech/manager';
import { Icon } from './icons';
import { WritingGate } from './Writing';

interface Props {
  clips: readonly Clip[];
  sources: Map<string, Source>;
  transcript: Transcript;
  onWrite: (segments: Segment[]) => void;
  /** A kijavított vagy behozott magyar felirat, ha van. */
  subtitles: readonly Title[];
  chapters: readonly { at: number; title: string }[];
  /** A fájl neve, kiterjesztés nélkül. */
  name: string;
  /** Innen kérték a beszéd leírását; a lapon egyszerre csak egy helyen lehet kérni. */
  asking: boolean;
  onAsk: () => void;
}

/** Az elhangzott szöveg fájlban, és belőle címkejavaslatok. */
export function ScriptSection({ clips, sources, transcript, onWrite, subtitles, chapters, name, asking, onAsk }: Props) {
  const [stamps, setStamps] = useState(false);
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [copied, setCopied] = useState<'tags' | 'hash' | null>(null);
  const lines = useMemo(() => spokenLines(placeWords(transcript, clips), placeTitles(subtitles, clips)), [transcript, clips, subtitles]);
  const tags = useMemo(() => suggestTags(lines), [lines]);
  const wanted = tags.filter((tag) => !off.has(tag));
  const copy = (kind: 'tags' | 'hash', text: string) => void navigator.clipboard.writeText(text).then(() => setCopied(kind), () => {});
  const download = () => {
    const url = URL.createObjectURL(new Blob([`\uFEFF${scriptOf(lines, chapters, stamps)}\n`], { type: 'text/plain;charset=utf-8' }));
    Object.assign(document.createElement('a'), { href: url, download: `${name}-atirat.txt` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  return (
    <section className="script" aria-labelledby="script-title">
      <h3 id="script-title">Átirat és címkék</h3>
      {lines.length === 0 ? (
        !speechPossible() ? <p className="note">Az átirat a feliratból készül. Telefonon feliratfájlt hozhatsz be: Több eszköz, Felirat.</p>
          : asking ? <WritingGate clips={clips} sources={sources} transcript={transcript} onWrite={onWrite} purpose="Az átirathoz" />
            : <button type="button" className="choice" onClick={onAsk}><Icon name="text" size={20} />Átirat készítése a beszédből</button>
      ) : (
        <>
          <p className="note">{subtitles.length > 0 ? 'A feliratból készül, a javításaiddal együtt.' : 'A gépi leírásból készül, ezért lehet benne hiba. Ha a Felirat ablakban kijavítod, abból készül.'}</p>
          <label className="check"><input type="checkbox" checked={stamps} onChange={(e) => setStamps(e.target.checked)} /><span><strong>Időpontok a bekezdések elején</strong></span></label>
          <button type="button" className="choice" onClick={download}><Icon name="download" size={20} />Átirat letöltése (TXT)</button>
          {tags.length === 0 ? <p className="note">Címkéhez nincs elég visszatérő szó ebben a videóban.</p> : (
            <>
              <p className="note">Ezekről beszélsz a legtöbbet. Koppints arra, ami nem kell; a ragozott szavakat beillesztés után írd át.</p>
              <div className="tags">{tags.map((tag) => <button type="button" key={tag} aria-pressed={!off.has(tag)} onClick={() => { const next = new Set(off); if (!next.delete(tag)) next.add(tag); setOff(next); setCopied(null); }}>{tag}</button>)}</div>
              <div className="report-actions">
                <button type="button" className="choice" disabled={wanted.length === 0} onClick={() => copy('tags', wanted.join(', '))}><Icon name={copied === 'tags' ? 'check' : 'copy'} size={20} />{copied === 'tags' ? 'Kimásolva' : 'Címkék másolása'}</button>
                <button type="button" className="choice" disabled={wanted.length === 0} onClick={() => copy('hash', wanted.slice(0, 3).map(asHashtag).join(' '))}><Icon name={copied === 'hash' ? 'check' : 'copy'} size={20} />{copied === 'hash' ? 'Kimásolva' : '3 hashtag a leírásba'}</button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
