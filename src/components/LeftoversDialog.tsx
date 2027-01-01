import { useEffect, useMemo, useRef, useState } from 'react';
import type { ThumbStore } from '../media/ThumbStore';
import { formatTime } from '../model/format';
import { leftovers, putBack, type Leftover } from '../model/leftovers';
import type { Project } from '../model/project';
import type { Clip, Source } from '../model/types';
import { ClipPicture } from './ClipPicture';
import { Icon } from './icons';
import { MiniPlayer, type MiniPlayerHandle } from './MiniPlayer';

interface Props {
  project: Pick<Project, 'clips' | 'dubs' | 'transcript'>;
  sources: Map<string, Source>;
  thumbs: ThumbStore;
  onPutBack: (clips: Clip[], at: number) => void;
  onClose: () => void;
}

const keyOf = (part: Leftover) => `${part.sourceId} ${part.from.toFixed(3)}`;
/** Ennyi sort rajzolunk ki egyszerre; csendek kivágása után több száz is lehet. */
const PAGE = 60;

/** Minden, ami kimaradt a videóból: meg lehet nézni, és egy gombbal vissza lehet tenni a helyére. */
export function LeftoversDialog({ project, sources, thumbs, onPutBack, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const player = useRef<MiniPlayerHandle>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [now, setNow] = useState(0);
  const [short, setShort] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => dialog.current?.showModal(), []);

  const all = useMemo(() => leftovers(project, sources), [project.clips, project.dubs, sources]);
  const few = all.filter((p) => p.to - p.from >= 1);
  const shown = short || few.length === 0 ? all : few;
  const part = shown.find((p) => keyOf(p) === chosen);
  const clip = useMemo((): Clip[] => (part ? [{ id: 'maradek', sourceId: part.sourceId, in: part.from, out: part.to, muted: false }] : []), [part?.sourceId, part?.from, part?.to]);
  const said = (p: Leftover) => project.transcript.words.filter((w) => w.sourceId === p.sourceId && w.from >= p.from - 0.1 && w.to <= p.to + 0.1).map((w) => w.text).join(' ');
  const several = new Set(all.map((p) => p.sourceId)).size > 1;

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="leftovers-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="leftovers-title">Kivágott részek</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      {part && (
        <>
          <MiniPlayer key={keyOf(part)} ref={player} clips={clip} sources={sources} time={now} onTime={setNow} />
          <button type="button" className="btn primary big" onClick={() => {
            const next = putBack(project.clips, part);
            onPutBack(next.clips, next.at);
            setChosen(null);
            setDone(`Visszatettem ide: ${formatTime(next.at)}.`);
          }}><Icon name="undo" />Visszateszem a helyére</button>
        </>
      )}
      {done && !part && <p role="status">{done}</p>}
      {all.length === 0 ? <p className="note">A felvételeidből minden benne van a videóban. Amit később kivágsz, azt itt találod meg.</p> : (
        <>
          {!part && <p className="note">Ezek maradtak ki a felvételeidből. Koppints arra, amelyiket megnéznéd.</p>}
          <ul className="part-list">
            {shown.slice(0, limit).map((p) => {
              const source = sources.get(p.sourceId)!;
              const text = said(p);
              return (
                <li key={keyOf(p)}>
                  <button type="button" aria-pressed={keyOf(p) === chosen} onClick={() => { setNow(0); setDone(null); setChosen(keyOf(p)); }}>
                    <ClipPicture thumbs={thumbs} source={source} time={(p.from + p.to) / 2} />
                    <span>
                      <strong>{formatTime(p.to - p.from)} hosszú</strong>
                      <span>{several && `${source.name}, `}a felvételben {formatTime(p.from)}–{formatTime(p.to)}</span>
                      {text && <q>{text.length > 90 ? `${text.slice(0, 90)}…` : text}</q>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {shown.length > limit && <button type="button" className="choice" onClick={() => setLimit(limit + PAGE)}>Továbbiak ({shown.length - limit})</button>}
          {few.length > 0 && few.length < all.length && (
            <label className="check">
              <input type="checkbox" checked={short} onChange={(e) => setShort(e.target.checked)} />
              <span><strong>Az egy másodpercnél rövidebbek is</strong><span>Még {all.length - few.length} rész.</span></span>
            </label>
          )}
        </>
      )}
    </dialog>
  );
}
