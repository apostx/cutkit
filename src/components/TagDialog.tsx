import { useEffect, useMemo, useRef, useState } from 'react';
import { formatTime } from '../model/format';
import { compilePath, pathAt } from '../model/path';
import { TITLE_COLORS, titleAt, type PlacedTitle, type Title } from '../model/titles';
import type { Clip, Source } from '../model/types';
import { inkOn } from '../picture/photo';
import { FollowBar } from './FollowBar';
import { Icon } from './icons';
import { MiniPlayer } from './MiniPlayer';
import { useTracked } from './useTracked';

interface Props {
  clips: readonly Clip[];
  sources: Map<string, Source>;
  time: number;
  color: string;
  value: PlacedTitle | null;
  onSave: (title: Title) => void;
  onRemove: () => void;
  onClose: () => void;
}

/** Ekkora részletet figyel a követés a megkoppintott pont körül, a kép szélességéhez mérve. */
const REGION = 0.1;

/** Címke, ami együtt mozog egy emberrel vagy tárggyal. */
export function TagDialog({ clips, sources, time, color: usual, value, onSave, onRemove, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState(value?.title.text ?? '');
  const [color, setColor] = useState(value?.title.color ?? usual);
  const tracked = useTracked({
    clips, sources, time, value: value && { from: value.from, to: value.to, points: value.title.points ?? [] },
    region: ({ scale = 1 }, { width, height }) => ({ width: REGION * scale, height: (REGION * scale * width) / height }),
  });
  const { now, from, to, points, near, until, following } = tracked;
  useEffect(() => dialog.current?.showModal(), []);
  const runs = useMemo(() => compilePath(points, clips), [points, clips]);
  const spot = now >= from && now < to ? pathAt(runs, now) : null;

  const save = () => {
    const title = titleAt(clips, from, { style: 'tag', text: text.trim(), sub: '', color, points }, to - from);
    if (title) onSave(value ? { ...title, id: value.title.id } : title);
    dialog.current?.close();
  };

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="tag-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="tag-title">Követő felirat</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <label className="field"><span>Mi álljon rajta?</span><input type="text" value={text} maxLength={40} placeholder="Ő itt Bodza" onChange={(e) => setText(e.target.value)} /></label>
      <MiniPlayer raw clips={clips} sources={sources} time={now} onTime={tracked.setNow} onPoint={tracked.mark}>
        {spot && <span className="tag-mark" style={{ left: `${spot.x * 100}%`, top: `${spot.y * 100}%`, background: color, color: inkOn(color), borderTopColor: color }}>{text.trim() || 'Ő itt Bodza'}</span>}
      </MiniPlayer>
      <p className="note">
        {points.length === 0 ? 'Koppints a képen arra, amire a felirat mutasson.'
          : until ? `Követtem ${formatTime(until.from)} és ${formatTime(until.to)} között. Játszd végig; ahol lecsúszik róla, ott állj meg, és koppints rá újra.`
          : `Ha elmozdul, kövesd magától, vagy tekerj odébb, és koppints rá újra. Eddig ${points.length} pont.`}
      </p>
      <FollowBar state={following} ready={near >= 0 && typeof VideoDecoder !== 'undefined'} onStart={tracked.track} />
      {near >= 0 && following.progress === null && !until && <button type="button" className="choice" onClick={tracked.drop}><Icon name="trash" size={18} />Az itteni pont törlése</button>}
      <fieldset className="swatches">
        <legend>Szín</legend>
        {TITLE_COLORS.map(([hex, name]) => <button type="button" key={hex} aria-label={name} aria-pressed={color === hex} style={{ background: hex }} onClick={() => setColor(hex)} />)}
      </fieldset>
      <div className="range">
        <button type="button" className="choice" onClick={() => tracked.setFrom(now)}>Innen induljon</button>
        <strong>{formatTime(from)} – {formatTime(to)}</strong>
        <button type="button" className="choice" onClick={() => tracked.setTo(now)}>Eddig tartson</button>
      </div>
      <div className="title-actions">
        {value && <button type="button" className="btn big" onClick={() => { onRemove(); dialog.current?.close(); }}><Icon name="trash" />Törlés</button>}
        <button type="button" className="btn primary big" disabled={!text.trim() || points.length === 0 || to - from < 0.3} onClick={save}><Icon name="check" />Kész</button>
      </div>
    </dialog>
  );
}
