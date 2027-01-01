import { useMemo, useState } from 'react';
import { chapterAt, chapterProblems, chapterText, placeChapters, type Chapters } from '../model/chapters';
import { formatTime } from '../model/format';
import { totalDuration } from '../model/timeline';
import { MiniPlayer } from './MiniPlayer';
import type { SaveProps } from './SaveDialog';
import { Icon } from './icons';

export function ChaptersTab({ clips, sources, time, covers, value, onChange }: SaveProps & { value: Chapters; onChange: (value: Chapters, merge?: string) => void }) {
  const [now, setNow] = useState(time);
  const [copied, setCopied] = useState(false);
  const list = useMemo(() => placeChapters(value, clips), [value, clips]);
  const text = chapterText(list);
  const problems = chapterProblems(list, totalDuration(clips));
  const taken = list.some(({ at }) => Math.abs(at - now) < 1);

  const change = (next: Chapters, merge?: string) => {
    setCopied(false);
    onChange(next, merge);
  };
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
      <MiniPlayer clips={clips} sources={sources} time={now} covers={covers} onTime={setNow} />
      <button type="button" className="choice" disabled={taken} onClick={add}><Icon name="plus" size={20} />Új fejezet itt: {formatTime(now, false)}</button>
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
          </li>
        ))}
      </ul>
      <textarea className="chapter-text" readOnly rows={Math.min(6, list.length)} value={text} aria-label="Fejezetlista a videó leírásához" />
      <div className="sheet-foot">
        {problems.length > 0
          ? <p className="note">A YouTube még nem fogadná el. {problems.join(' ')}</p>
          : <p className="note">Másold a videó leírásába, a YouTube magától felismeri.</p>}
        <button type="button" className="btn primary big" onClick={copy}><Icon name={copied ? 'check' : 'copy'} />{copied ? 'Kimásolva' : 'Lista másolása'}</button>
      </div>
    </>
  );
}
