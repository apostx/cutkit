import { useEffect, useRef, useState } from 'react';
import type { Logo } from '../model/logo';
import type { Source } from '../model/types';
import { logoBox, readPhoto, type Picture } from '../picture/inserts';
import { thumbnailFrame } from '../picture/thumbnail';
import { Icon } from './icons';

interface Props {
  value: Logo | null;
  /** A mostani logó képe, ha már van. */
  media: Source | null;
  frame: { source: Source; time: number };
  size: { width: number; height: number };
  /** Képfájl beolvasása; hibánál érthető üzenettel tér vissza. */
  onRead: (file: File) => Promise<Source>;
  onSave: (logo: Logo, media: Source) => void;
  onRemove: () => void;
  onClose: () => void;
}

const PLACES: [Logo['place'], string][] = [['top-left', 'Bal fent'], ['top-right', 'Jobb fent'], ['bottom-left', 'Bal lent'], ['bottom-right', 'Jobb lent']];

export function LogoDialog({ value, media, frame, size, onRead, onSave, onRemove, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<Omit<Logo, 'mediaId'>>(value ?? { place: 'top-right', size: 0.16, opacity: 0.85 });
  const [image, setImage] = useState(media);
  const [picture, setPicture] = useState<Picture | null>(null);
  const [base, setBase] = useState<OffscreenCanvas | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => {
    let stale = false;
    thumbnailFrame(frame.source, frame.time, 960).then((found) => { if (!stale) setBase(found); }, () => {});
    return () => { stale = true; };
  }, [frame.source, frame.time]);
  useEffect(() => {
    let stale = false;
    setPicture(null);
    if (image) readPhoto(image.file).then((found) => { if (!stale) setPicture(found); }, () => {});
    return () => { stale = true; };
  }, [image]);

  const width = 960;
  const height = Math.round((960 * size.height) / size.width / 2) * 2;
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    context.fillStyle = '#0d151b';
    context.fillRect(0, 0, width, height);
    if (base) {
      const scale = Math.min(width / base.width, height / base.height);
      context.drawImage(base, (width - base.width * scale) / 2, (height - base.height * scale) / 2, base.width * scale, base.height * scale);
    }
    if (!picture) return;
    const box = logoBox(draft.place, draft.size, picture, width, height);
    context.globalAlpha = draft.opacity;
    picture.draw(context, 0, 0, picture.width, picture.height, box.x, box.y, box.width, box.height);
    context.globalAlpha = 1;
  }, [base, picture, height, draft]);

  const pick = async (file: File) => {
    setError(null);
    try {
      const source = await onRead(file);
      if (!source.still) throw new Error('Logónak képet válassz, például átlátszó hátterű PNG-t.');
      setImage(source);
    } catch (problem) {
      setError((problem as Error).message);
    }
  };

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="logo-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="logo-title">Logó</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <input ref={input} type="file" accept="image/*" hidden data-testid="logo-input" onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) void pick(file);
      }} />
      {error && <p className="error" role="alert">{error}</p>}
      {!image ? (
        <>
          <p className="note">Végig látszik a videó sarkában, az intró és az outró kivételével. Átlátszó hátterű PNG a legszebb.</p>
          <button type="button" className="btn primary big" onClick={() => input.current?.click()}><Icon name="logo" />Kép kiválasztása</button>
        </>
      ) : (
        <>
          <canvas ref={canvas} className="title-preview" width={width} height={height} role="img" aria-label="Előnézet"
            style={{ aspectRatio: `${width} / ${height}`, width: `min(100%, ${(26 * width) / height}dvh)` }} />
          <fieldset className="sizes corners">
            <legend>Melyik sarokban</legend>
            {PLACES.map(([place, label]) => <button type="button" key={place} aria-pressed={draft.place === place} onClick={() => setDraft({ ...draft, place })}>{label}</button>)}
          </fieldset>
          <label className="slide"><span>Méret</span><input type="range" min={0.06} max={0.35} step={0.01} value={draft.size} onChange={(e) => setDraft({ ...draft, size: Number(e.target.value) })} /></label>
          <label className="slide"><span>Erősség</span><input type="range" min={0.2} max={1} step={0.05} value={draft.opacity} onChange={(e) => setDraft({ ...draft, opacity: Number(e.target.value) })} /></label>
          <p className="note">Mivel minden képkockán ott van, a teljes videót újra kell kódolni: a mentés lassabb lesz. <button type="button" className="link" onClick={() => input.current?.click()}>Másik kép</button></p>
          <div className="title-actions">
            {value && <button type="button" className="btn big" onClick={() => { onRemove(); dialog.current?.close(); }}><Icon name="trash" />Törlés</button>}
            <button type="button" className="btn primary big" disabled={!picture} onClick={() => { onSave({ ...draft, mediaId: image.id }, image); dialog.current?.close(); }}><Icon name="check" />Kész</button>
          </div>
        </>
      )}
    </dialog>
  );
}
