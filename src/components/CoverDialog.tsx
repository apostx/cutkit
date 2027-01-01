import { useEffect, useMemo, useRef, useState } from 'react';
import { coverBox, placeCovers, type Cover, type CoverFill, type CoverShape } from '../model/covers';
import { formatTime } from '../model/format';
import { mergePoints, setPoint } from '../model/path';
import { clipLength, clipStart, locate, newId, speedOf, totalDuration } from '../model/timeline';
import type { Clip, Source } from '../model/types';
import { CoverKinds } from './FacesDialog';
import { FollowBar } from './FollowBar';
import { Icon } from './icons';
import { MiniPlayer } from './MiniPlayer';
import { useFollow } from './useFollow';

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
/** Ennyivel tovább takar, mint amíg a követés biztos volt, másodperc. */
const HOLD = 0.3;
const FILLS: [CoverFill, string][] = [['blur', 'Elmosva'], ['black', 'Feketén']];

export function CoverDialog({ clips, sources, time, value, onSave, onRemove, onFaces, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const total = totalDuration(clips);
  const [now, setNow] = useState(time);
  const [from, setFrom] = useState(value?.from ?? Math.min(time, Math.max(0, total - 1)));
  const [to, setTo] = useState(value?.to ?? Math.min(total, time + 5));
  const [draft, setDraft] = useState<Pick<Cover, 'shape' | 'fill' | 'size' | 'points'>>(value?.cover ?? { shape: 'round', fill: 'blur', size: 0.14, points: [] });
  useEffect(() => dialog.current?.showModal(), []);

  const length = to - from;
  const cover = useMemo((): Cover | null => {
    const start = locate(clips, from);
    if (!start || length < 0.2) return null;
    return { ...draft, id: value?.cover.id ?? newId(), sourceId: clips[start.index].sourceId, time: start.sourceTime, length };
  }, [draft, clips, from, length]);
  const placed = useMemo(() => (cover ? placeCovers([cover], clips) : []), [cover, clips]);

  const here = locate(clips, now);
  const hereId = here && clips[here.index].sourceId;
  const near = here ? draft.points.findIndex((p) => p.sourceId === hereId && Math.abs(p.time - here.sourceTime) < 0.15) : -1;
  const mark = (x: number, y: number) => {
    if (!here) return;
    setDraft({ ...draft, points: setPoint(draft.points, { sourceId: hereId!, time: here.sourceTime, x, y }) });
    // Ha a kijelölt időn kívül koppint, nyilván ott is takarni szeretne.
    if (now < from) setFrom(now);
    if (now >= to) setTo(Math.min(total, now + 1));
  };

  const following = useFollow();
  const [until, setUntil] = useState<{ from: number; to: number } | null>(null);
  /** A megkoppintott részletet végigkíséri, amíg látszik, és a kitakarás idejét is ahhoz igazítja. */
  const track = async () => {
    const clip = here && clips[here.index];
    const point = draft.points[near];
    if (!clip || !point) return;
    const source = sources.get(clip.sourceId)!;
    const box = coverBox({ ...draft, size: draft.size * (point.scale ?? 1) }, point, 1, source.height / source.width);
    const region = { x: point.x, y: point.y, width: box.width, height: (box.height * source.width) / source.height };
    const found = await following.follow({ file: source.file, from: clip.in, to: clip.out, time: point.time, region });
    if (!found?.length) return;
    const points = found.map(({ scale, ...p }) => ({ ...p, sourceId: clip.sourceId, scale: scale * (point.scale ?? 1) }));
    setDraft((old) => ({ ...old, points: mergePoints(old.points, points) }));
    // Ahol eltűnt, ott még egy kicsit marad a folt: a széle tovább látszhat, mint a közepe.
    const start = clipStart(clips, here.index);
    const at = (sourceTime: number) => start + (sourceTime - clip.in) / speedOf(clip);
    const seen = { from: Math.max(start, at(points[0].time) - HOLD), to: Math.min(start + clipLength(clip), at(points[points.length - 1].time) + HOLD) };
    const joined = draft.points.length > 1;
    setFrom(joined ? Math.min(from, seen.from) : seen.from);
    setTo(joined ? Math.max(to, seen.to) : seen.to);
    setUntil(seen);
  };

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="cover-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="cover-title">Kitakarás</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      {onFaces && <CoverKinds faces={false} onChange={onFaces} />}
      <MiniPlayer raw clips={clips} sources={sources} time={now} covers={placed} onTime={setNow} onPoint={mark} />
      <p className="note">
        {draft.points.length === 0 ? 'Koppints a képen arra, amit takarni kell.'
          : until ? `Követtem ${formatTime(until.from)} és ${formatTime(until.to)} között. Játszd végig; ahol lecsúszik róla, ott állj meg, és koppints rá újra.`
          : `Ha elmozdul, tekerj odébb, és koppints rá újra: a pontok között magától mozog. Eddig ${draft.points.length} pont.`}
      </p>
      <FollowBar state={following} ready={near >= 0 && typeof VideoDecoder !== 'undefined'} onStart={track} />
      {near >= 0 && following.progress === null && !until && (
        <button type="button" className="choice" onClick={() => setDraft({ ...draft, points: draft.points.filter((_, i) => i !== near) })}><Icon name="trash" size={18} />Az itteni pont törlése</button>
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
        <button type="button" className="btn primary big" disabled={!cover || draft.points.length === 0} onClick={() => { onSave(cover!); dialog.current?.close(); }}><Icon name="check" />Kész</button>
      </div>
    </dialog>
  );
}
