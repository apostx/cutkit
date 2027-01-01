import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { ThumbStore } from '../media/ThumbStore';
import { formatTime } from '../model/format';
import { clipLength, clipStart, moveTo, remove, totalDuration } from '../model/timeline';
import type { Clip, Source } from '../model/types';
import { ClipPicture } from './ClipPicture';
import { Icon } from './icons';

interface Props {
  clips: readonly Clip[];
  sources: Map<string, Source>;
  thumbs: ThumbStore;
  current: number;
  onChange: (clips: Clip[], at: number) => void;
  onGo: (time: number) => void;
  onClose: () => void;
}

/** Az összes darab egymás mellett, képpel: húzással átrendezhető. */
export function OverviewDialog({ clips, sources, thumbs, current, onChange, onGo, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const grid = useRef<HTMLOListElement>(null);
  const [chosen, setChosen] = useState<string | null>(clips[current]?.id ?? null);
  const [drag, setDrag] = useState<{ id: string; order: Clip[] } | null>(null);
  useEffect(() => dialog.current?.showModal(), []);
  const order = drag?.order ?? clips;
  const index = clips.findIndex((c) => c.id === chosen);
  const clip = clips[index] as Clip | undefined;

  const put = (to: number) => {
    const next = moveTo(clips, index, to);
    onChange(next, clipStart(next, next.findIndex((c) => c.id === chosen)));
  };
  /** Húzás közben már az új sorrend látszik; a felengedés véglegesíti, egy visszavonható lépésként. */
  const grab = (event: PointerEvent<HTMLElement>, item: Clip) => {
    if (event.button !== 0 || item.fixed) return;
    // Ujjal csak a fogantyúnál, különben nem lehetne görgetni.
    if (event.pointerType !== 'mouse' && !(event.target as HTMLElement).closest('.grip')) return;
    const target = event.currentTarget;
    const from = { x: event.clientX, y: event.clientY };
    let live: Clip[] | null = null;
    const over = (e: globalThis.PointerEvent) => {
      if (!live && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 8) return;
      if (!live) {
        target.setPointerCapture(event.pointerId);
        live = [...clips];
      }
      e.preventDefault();
      const cards = [...grid.current!.children].map((el) => el.getBoundingClientRect());
      let best = -1;
      let distance = Infinity;
      cards.forEach((box, i) => {
        const d = Math.hypot(e.clientX - box.x - box.width / 2, e.clientY - box.y - box.height / 2);
        if (d < distance) [best, distance] = [i, d];
      });
      const at = live.findIndex((c) => c.id === item.id);
      if (best !== at) live = moveTo(live, at, best);
      setDrag({ id: item.id, order: live });
    };
    const end = (e: globalThis.PointerEvent) => {
      target.removeEventListener('pointermove', over);
      target.removeEventListener('pointerup', end);
      target.removeEventListener('pointercancel', end);
      setDrag(null);
      setChosen(item.id);
      if (live && e.type === 'pointerup' && live.some((c, i) => c.id !== clips[i].id)) onChange(live, clipStart(live, live.findIndex((c) => c.id === item.id)));
    };
    target.addEventListener('pointermove', over);
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
  };

  return (
    <dialog ref={dialog} className="sheet wide" aria-labelledby="overview-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="overview-title">Képes áttekintő</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <p className="note">{clips.length} darab, összesen {formatTime(totalDuration(clips), false)}. Húzd arrébb, amelyik máshová való.<span className="phone-only"> Telefonon a kép alatti fogantyúnál fogd meg.</span></p>
      <ol className="cards" ref={grid}>
        {order.map((c, i) => {
          const source = sources.get(c.sourceId)!;
          return (
            <li key={c.id} className={drag?.id === c.id ? 'dragged' : ''}>
              <button type="button" aria-pressed={c.id === chosen} aria-label={`${i + 1}. darab, ${source.name}, ${formatTime(clipLength(c))}`}
                onPointerDown={(e) => grab(e, c)} onClick={() => setChosen(c.id)} onDoubleClick={() => { onGo(clipStart(clips, i)); dialog.current?.close(); }}>
                <ClipPicture thumbs={thumbs} source={source} time={Math.min(c.in + Math.min(0.5, (c.out - c.in) / 2), source.duration)} />
                <span><strong>{i + 1}.</strong> {formatTime(clipLength(c))}</span>
                {!c.fixed && <i className="grip" aria-hidden="true"><Icon name="grip" size={18} /></i>}
              </button>
            </li>
          );
        })}
      </ol>
      <div className="sheet-foot">
        <div className="card-actions">
          <button type="button" className="choice" disabled={!clip} onClick={() => { onGo(clipStart(clips, index)); dialog.current?.close(); }}>Ide ugrom</button>
          <button type="button" className="choice" disabled={!clip || moveTo(clips, index, index - 1)[index] === clip} onClick={() => put(index - 1)}><Icon name="left" size={18} />Előrébb</button>
          <button type="button" className="choice" disabled={!clip || moveTo(clips, index, index + 1)[index] === clip} onClick={() => put(index + 1)}><Icon name="right" size={18} />Hátrébb</button>
          <button type="button" className="choice" disabled={!clip || clips.length < 2} onClick={() => {
            const next = remove(clips, index);
            setChosen(next[Math.min(index, next.length - 1)]?.id ?? null);
            onChange(next, clipStart(next, Math.min(index, next.length - 1)));
          }}><Icon name="trash" size={18} />Törlés</button>
        </div>
      </div>
    </dialog>
  );
}
