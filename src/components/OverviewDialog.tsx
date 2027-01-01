import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { ThumbStore } from '../media/ThumbStore';
import { formatTime } from '../model/format';
import { clipLength, clipStart, gainOf, isMuted, moveMany, moveTo, remove, totalDuration } from '../model/timeline';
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
  /** Több darab kijelölve; null, ha egyszerre csak egyet lehet. */
  const [many, setMany] = useState<ReadonlySet<string> | null>(null);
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
    if (event.button !== 0 || item.fixed || many) return;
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

  const marked = many ? clips.filter((c) => many.has(c.id)) : [];
  const toggle = (id: string) => setMany((old) => {
    const next = new Set(old);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  /** A kijelöltek módosítása egy lépésben; a lejátszófej az elsőhöz áll. */
  const all = (next: Clip[]) => onChange(next, clipStart(next, Math.max(0, next.findIndex((c) => many!.has(c.id)))));
  const same = (next: readonly Clip[]) => next.every((c, i) => c === clips[i]);
  const free = marked.filter((c) => !c.fixed);
  const silent = marked.length > 0 && marked.every((c) => c.muted);
  const louder = (by: number) => all(clips.map((c) => {
    if (!many!.has(c.id)) return c;
    const { gain: _, ...rest } = c;
    const gain = Math.min(3, Math.round(gainOf(c) * by * 20) / 20);
    return gain === 1 ? rest : { ...rest, gain };
  }));

  return (
    <dialog ref={dialog} className="sheet wide" aria-labelledby="overview-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="overview-title">Képes áttekintő</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <div className="card-mode">
        <button type="button" className="choice" aria-pressed={!!many} onClick={() => setMany(many ? null : new Set(chosen ? [chosen] : []))}><Icon name="check" size={18} />Többet jelölök ki</button>
        {many && <button type="button" className="choice" onClick={() => setMany(many.size === clips.length ? new Set() : new Set(clips.map((c) => c.id)))}>{many.size === clips.length ? 'Egyiket sem' : 'Mindet'}</button>}
      </div>
      <p className="note">{many ? `${many.size} darab kijelölve, ${formatTime(totalDuration(marked), false)}. Koppints a képekre.` : <>{clips.length} darab, összesen {formatTime(totalDuration(clips), false)}. Húzd arrébb, amelyik máshová való.<span className="phone-only"> Telefonon a kép alatti fogantyúnál fogd meg.</span></>}</p>
      <ol className="cards" ref={grid}>
        {order.map((c, i) => {
          const source = sources.get(c.sourceId)!;
          return (
            <li key={c.id} className={drag?.id === c.id ? 'dragged' : ''}>
              <button type="button" aria-pressed={many ? many.has(c.id) : c.id === chosen} aria-label={`${i + 1}. darab, ${source.name}, ${formatTime(clipLength(c))}`}
                onPointerDown={(e) => grab(e, c)} onClick={() => (many ? toggle(c.id) : setChosen(c.id))} onDoubleClick={() => { if (many) return; onGo(clipStart(clips, i)); dialog.current?.close(); }}>
                <ClipPicture thumbs={thumbs} source={source} time={Math.min(c.in + Math.min(0.5, (c.out - c.in) / 2), source.duration)} />
                {many && <i className="mark" aria-hidden="true">{many.has(c.id) && <Icon name="check" size={16} />}</i>}
                <span><strong>{i + 1}.</strong> {formatTime(clipLength(c))}{isMuted(c) ? ' · néma' : gainOf(c) !== 1 ? ` · ${Math.round(gainOf(c) * 100)}%` : ''}</span>
                {!many && !c.fixed && <i className="grip" aria-hidden="true"><Icon name="grip" size={18} /></i>}
              </button>
            </li>
          );
        })}
      </ol>
      <div className="sheet-foot">
        {many ? (
          <div className="card-actions">
            {([['first', 'Legelőre'], [-1, 'Előrébb'], [1, 'Hátrébb'], ['last', 'Leghátra']] as const).map(([where, label]) => (
              <button type="button" className="choice" key={label} disabled={free.length === 0 || same(moveMany(clips, many, where))} onClick={() => all(moveMany(clips, many, where))}>{label}</button>
            ))}
            <button type="button" className="choice" disabled={marked.length === 0} onClick={() => louder(0.8)}>Halkabb</button>
            <button type="button" className="choice" disabled={marked.length === 0} onClick={() => louder(1.25)}>Hangosabb</button>
            <button type="button" className="choice" disabled={marked.length === 0} onClick={() => all(clips.map((c) => (many.has(c.id) ? { ...c, muted: !silent } : c)))}><Icon name={silent ? 'sound' : 'mute'} size={18} />{silent ? 'Hang vissza' : 'Némítás'}</button>
            <button type="button" className="choice" disabled={marked.length === 0 || marked.length === clips.length} onClick={() => {
              onChange(clips.filter((c) => !many.has(c.id)), clipStart(clips, clips.findIndex((c) => many.has(c.id))));
              setMany(new Set());
            }}><Icon name="trash" size={18} />Törlés</button>
          </div>
        ) : <div className="card-actions">
          <button type="button" className="choice" disabled={!clip} onClick={() => { onGo(clipStart(clips, index)); dialog.current?.close(); }}>Ide ugrom</button>
          <button type="button" className="choice" disabled={!clip || moveTo(clips, index, index - 1)[index] === clip} onClick={() => put(index - 1)}><Icon name="left" size={18} />Előrébb</button>
          <button type="button" className="choice" disabled={!clip || moveTo(clips, index, index + 1)[index] === clip} onClick={() => put(index + 1)}><Icon name="right" size={18} />Hátrébb</button>
          <button type="button" className="choice" disabled={!clip || clips.length < 2} onClick={() => {
            const next = remove(clips, index);
            setChosen(next[Math.min(index, next.length - 1)]?.id ?? null);
            onChange(next, clipStart(next, Math.min(index, next.length - 1)));
          }}><Icon name="trash" size={18} />Törlés</button>
        </div>}
      </div>
    </dialog>
  );
}
