import { useEffect, useMemo, useRef, useState } from 'react';
import { coverBox, placeCovers, type Cover, type CoverFill, type CoverShape } from '../model/covers';
import { formatTime } from '../model/format';
import { locate, newId } from '../model/timeline';
import type { Clip, Source } from '../model/types';
import { CoverKinds } from './FacesDialog';
import { FollowBar } from './FollowBar';
import { Icon } from './icons';
import { MiniPlayer } from './MiniPlayer';
import { useTracked } from './useTracked';

interface Props {
  clips: readonly Clip[];
  sources: Map<string, Source>;
  time: number;
  /** Meglévő szerkesztése a mostani helyével, vagy null, ha új. */
  value: { cover: Cover; from: number; to: number } | null;
  onSave: (cover: Cover) => void;
  onRemove: () => void;
  /** Át az arcok önműködő kitakarásához; meglévő szerkesztésekor nincs. */
  onFaces?: () => void;
  onClose: () => void;
}

const SHAPES: [CoverShape, string][] = [['round', 'Kerek (arc)'], ['square', 'Szögletes (rendszám)']];
const FILLS: [CoverFill, string][] = [['blur', 'Elmosva'], ['black', 'Feketén']];

export function CoverDialog({ clips, sources, time, value, onSave, onRemove, onFaces, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<Pick<Cover, 'shape' | 'fill' | 'size'>>(value?.cover ?? { shape: 'round', fill: 'blur', size: 0.14 });
  const { now, setNow, from, setFrom, to, setTo, points, near, mark, track, until, following, drop } = useTracked({
    clips, sources, time, value: value && { from: value.from, to: value.to, points: value.cover.points },
    region: (point, source) => {
      const box = coverBox({ ...draft, size: draft.size * (point.scale ?? 1) }, point, 1, source.height / source.width);
      return { width: box.width, height: (box.height * source.width) / source.height };
    },
  });
  useEffect(() => dialog.current?.showModal(), []);

  const length = to - from;
  const cover = useMemo((): Cover | null => {
    const start = locate(clips, from);
    if (!start || length < 0.2) return null;
    return { ...draft, points, id: value?.cover.id ?? newId(), sourceId: clips[start.index].sourceId, time: start.sourceTime, length };
  }, [draft, points, clips, from, length]);
  const placed = useMemo(() => (cover ? placeCovers([cover], clips) : []), [cover, clips]);

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="cover-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="cover-title">Kitakarás</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      {onFaces && <CoverKinds faces={false} onChange={onFaces} />}
      <MiniPlayer raw clips={clips} sources={sources} time={now} covers={placed} onTime={setNow} onPoint={mark} />
      <p className="note">
        {points.length === 0 ? 'Koppints a képen arra, amit takarni kell.'
          : until ? `Követtem ${formatTime(until.from)} és ${formatTime(until.to)} között. Játszd végig; ahol lecsúszik róla, ott állj meg, és koppints rá újra.`
          : `Ha elmozdul, tekerj odébb, és koppints rá újra: a pontok között magától mozog. Eddig ${points.length} pont.`}
      </p>
      <FollowBar state={following} ready={near >= 0 && typeof VideoDecoder !== 'undefined'} onStart={track} />
      {near >= 0 && following.progress === null && !until && (
        <button type="button" className="choice" onClick={drop}><Icon name="trash" size={18} />Az itteni pont törlése</button>
      )}
      <label className="slide">
        <span>Méret</span>
        <input type="range" min={0.04} max={0.6} step={0.01} value={draft.size} onChange={(e) => setDraft({ ...draft, size: Number(e.target.value) })} />
      </label>
      <fieldset className="sizes">
        <legend>Alak</legend>
        {SHAPES.map(([id, label]) => <button type="button" key={id} aria-pressed={draft.shape === id} onClick={() => setDraft({ ...draft, shape: id })}>{label}</button>)}
      </fieldset>
      <fieldset className="sizes">
        <legend>Hogyan</legend>
        {FILLS.map(([id, label]) => <button type="button" key={id} aria-pressed={draft.fill === id} onClick={() => setDraft({ ...draft, fill: id })}>{label}</button>)}
      </fieldset>
      <div className="range">
        <button type="button" className="choice" onClick={() => setFrom(now)}>Innen induljon</button>
        <strong>{formatTime(from)} – {formatTime(to)}</strong>
        <button type="button" className="choice" onClick={() => setTo(now)}>Eddig tartson</button>
      </div>
      <p className="note">Mentés előtt játszd végig, hogy mindenhol takarja-e. A bélyegképre is rákerül.</p>
      <div className="title-actions">
        {value && <button type="button" className="btn big" onClick={() => { onRemove(); dialog.current?.close(); }}><Icon name="trash" />Törlés</button>}
        <button type="button" className="btn primary big" disabled={!cover || points.length === 0} onClick={() => { onSave(cover!); dialog.current?.close(); }}><Icon name="check" />Kész</button>
      </div>
    </dialog>
  );
}
