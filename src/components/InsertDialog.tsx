import { useEffect, useRef, useState } from 'react';
import { formatTime } from '../model/format';
import type { InsertDraft, InsertPlace, InsertSpot } from '../model/inserts';
import { TITLE_LENGTHS } from '../model/titles';
import type { Source } from '../model/types';
import { asPicture, insertBox, paintInsert, readPhoto, type Picture } from '../picture/inserts';
import { thumbnailFrame } from '../picture/thumbnail';
import { Icon } from './icons';
import { useDrag } from './useDrag';

interface Props {
  /** Meglévő szerkesztése, vagy null, ha új. */
  value: InsertDraft | null;
  media: Source;
  /** Hol jelenik meg a kész videóban, és meddig tart a videó. */
  at: number;
  total: number;
  frame: { source: Source; time: number };
  size: { width: number; height: number };
  /** A felvétellel egyszerre készült kamerakép. */
  linked: boolean;
  onSave: (draft: InsertDraft) => void;
  onRemove: () => void;
  onClose: () => void;
}

const CORNERS: [InsertPlace, string][] = [['top-left', 'Bal fent'], ['top-right', 'Jobb fent'], ['bottom-left', 'Bal lent'], ['bottom-right', 'Jobb lent']];
const SHORTEST = 0.5;

export function InsertDialog({ value, media, at, total, frame, size, linked, onSave, onRemove, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const room = Math.max(SHORTEST, total - at);
  const [draft, setDraft] = useState<InsertDraft>(value ? { place: value.place, ...(value.spot && { spot: value.spot }), start: value.start, length: value.length, sound: value.sound } : { place: 'full', start: 0, length: Math.min(room, media.still ? 5 : media.duration), sound: false });
  const [base, setBase] = useState<OffscreenCanvas | null>(null);
  const [picture, setPicture] = useState<Picture | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => dialog.current?.showModal(), []);

  useEffect(() => {
    let stale = false;
    thumbnailFrame(frame.source, frame.time, 960).then((found) => { if (!stale) setBase(found); }, () => {});
    return () => { stale = true; };
  }, [frame.source, frame.time]);

  useEffect(() => {
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const found = media.still ? await readPhoto(media.file)
          : await thumbnailFrame(media, draft.start + 0.01, 960).then((c) => asPicture(c, c.width, c.height));
        if (!stale) setPicture(found);
      } catch (problem) {
        if (!stale) setError((problem as Error).message);
      }
    }, picture ? 150 : 0);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [media, draft.start]);

  const width = 960;
  const height = Math.round((960 * size.height) / size.width / 2) * 2;
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    context.fillStyle = '#0d151b';
    context.fillRect(0, 0, width, height);
    if (base) {
      const scale = Math.min(width / base.width, height / base.height);
      const [w, h] = [base.width * scale, base.height * scale];
      context.drawImage(base, (width - w) / 2, (height - h) / 2, w, h);
    }
    if (picture) paintInsert(context, picture, draft.place, insertBox(draft.place, picture, width, height, draft.spot), media.still ? 0 : null);
  }, [base, picture, height, draft.place, draft.spot, media.still]);
  /** Ahol most van: innen indul a mozgatás. */
  const spotNow = (): InsertSpot => {
    if (draft.place === 'free' && draft.spot) return draft.spot;
    const box = picture ? insertBox(draft.place === 'full' || draft.place === 'free' ? 'top-right' : draft.place, picture, width, height) : { x: 0.6 * width, y: 0.05 * height, width: 0.32 * width, height: 0.3 * height };
    return { x: (box.x + box.width / 2) / width, y: (box.y + box.height / 2) / height, size: box.width / width / (height > width ? 1.4 : 1) };
  };
  const drag = useDrag(draft.place === 'full' ? null : spotNow, (spot) => setDraft((old) => ({ ...old, place: 'free', spot })));

  const longest = Math.min(room, media.still ? 30 : Math.max(SHORTEST, media.duration - draft.start));
  const length = Math.min(draft.length, longest);

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="insert-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="insert-title">{media.still ? 'Fotó a videón' : 'Videó a videón'}</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <canvas ref={canvas} className="title-preview" width={width} height={height} role="img" aria-label="Előnézet" {...drag}
        style={{ ...drag.style, aspectRatio: `${width} / ${height}`, width: `min(100%, ${(26 * width) / height}dvh)` }} />
      {error && <p className="error" role="alert">{error}</p>}
      <fieldset className="sizes">
        <legend>Hol látszik</legend>
        <button type="button" aria-pressed={draft.place === 'full'} onClick={() => setDraft({ ...draft, place: 'full' })}>Teljes képen</button>
        <button type="button" aria-pressed={draft.place !== 'full' && draft.place !== 'free'} onClick={() => setDraft({ ...draft, place: draft.place === 'full' || draft.place === 'free' ? 'top-right' : draft.place })}>Sarokban</button>
        <button type="button" aria-pressed={draft.place === 'free'} onClick={() => setDraft({ ...draft, place: 'free', spot: spotNow() })}>Bárhol</button>
      </fieldset>
      {draft.place === 'free' && draft.spot && (
        <>
          <p className="note">Húzd a képen oda, ahová szeretnéd.</p>
          <label className="slide">
            <span>Mérete</span>
            <input type="range" min={0.1} max={1} step={0.01} value={draft.spot.size} aria-valuetext={`${Math.round(draft.spot.size * 100)}%`} onChange={(e) => setDraft({ ...draft, spot: { ...draft.spot!, size: Number(e.target.value) } })} />
            <span className="mini-time">{Math.round(draft.spot.size * 100)}%</span>
          </label>
        </>
      )}
      {draft.place !== 'full' && draft.place !== 'free' && (
        <fieldset className="sizes corners">
          <legend>Melyik sarokban</legend>
          {CORNERS.map(([id, label]) => (
            <button type="button" key={id} aria-pressed={draft.place === id} onClick={() => setDraft({ ...draft, place: id })}>{label}</button>
          ))}
        </fieldset>
      )}
      {media.still ? (
        <fieldset className="sizes">
          <legend>Meddig látszik</legend>
          {TITLE_LENGTHS.map((seconds) => (
            <button type="button" key={seconds} aria-pressed={draft.length === seconds} onClick={() => setDraft({ ...draft, length: seconds })}>{seconds} mp</button>
          ))}
        </fieldset>
      ) : (
        <>
          {linked ? <p className="note">A felvétellel egyszerre készült, ezért vele együtt vágódik.</p> : (
            <>
              <label className="slide">
                <span>Innen induljon</span>
                <input type="range" min={0} max={Math.max(0, media.duration - SHORTEST)} step={0.1} value={draft.start} aria-valuetext={formatTime(draft.start)}
                  onChange={(e) => setDraft({ ...draft, start: Number(e.target.value) })} />
                <span className="mini-time">{formatTime(draft.start)}</span>
              </label>
              <label className="slide">
                <span>Ennyi ideig</span>
                <input type="range" min={SHORTEST} max={longest} step={0.1} value={length} aria-valuetext={formatTime(length)}
                  onChange={(e) => setDraft({ ...draft, length: Number(e.target.value) })} />
                <span className="mini-time">{formatTime(length)}</span>
              </label>
            </>
          )}
          {media.hasAudio && (
            <label className="check">
              <input type="checkbox" checked={draft.sound} onChange={(e) => setDraft({ ...draft, sound: e.target.checked })} />
              <span><strong>A hangja is szóljon</strong><span>Az eredeti hang mellett, például reakcióvideónál.</span></span>
            </label>
          )}
        </>
      )}
      <p className="note">A videód hangja közben megy tovább.</p>
      <div className="title-actions">
        {value && <button type="button" className="btn big" onClick={() => { onRemove(); dialog.current?.close(); }}><Icon name="trash" />Törlés</button>}
        <button type="button" className="btn primary big" disabled={!picture} onClick={() => { onSave(linked ? draft : { ...draft, length }); dialog.current?.close(); }}>
          <Icon name="check" />{value ? 'Kész' : `Beteszem ide: ${formatTime(at)}`}
        </button>
      </div>
    </dialog>
  );
}
