import { useEffect, useRef, useState } from 'react';
import { stillVideo } from '../export/still';
import type { PlacedTitle } from '../model/titles';
import type { Source } from '../model/types';
import { inkOn, paintCard } from '../picture/photo';
import { loadTitleFonts, paintPlaced } from '../picture/titles';
import { Icon } from './icons';
import { Trouble } from './Trouble';

export const CARD_COLORS = [['#101820', 'Fekete'], ['#0e5a60', 'Petrol'], ['#1f3a8a', 'Kék'], ['#7a1f3d', 'Bordó'], ['#d2401e', 'Piros'], ['#ffd23f', 'Sárga'], ['#f4efe6', 'Krém']] as const;
const LENGTHS = [2, 3, 5];

export interface CardDraft {
  text: string;
  sub: string;
  color: string;
  length: number;
}

interface Props {
  value: CardDraft | null;
  size: { width: number; height: number };
  /** Hová kerül, a gombra írva. */
  place: string;
  /** `media` null, ha a lap színe nem változott. */
  onSave: (draft: CardDraft, ink: string, media: Source | null) => void;
  onRemove: () => void;
  onClose: () => void;
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Színes lap nagy szöveggel két jelenet között. */
export function CardDialog({ value, size, place, onSave, onRemove, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [draft, setDraft] = useState<CardDraft>(value ?? { text: '', sub: '', color: CARD_COLORS[1][0], length: 3 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => dialog.current?.showModal(), []);
  const [width, height] = [960, even((960 * size.height) / size.width)];
  const { text, sub, color, length } = draft;
  useEffect(() => {
    let stale = false;
    const sample: PlacedTitle = { from: 0, to: length, title: { id: 'minta', sourceId: '', time: 0, length, style: 'card', text: text.trim() || 'Második rész', sub: text.trim() ? sub : sub || 'a gyakorlat', color: inkOn(color) } };
    void loadTitleFonts([sample.title]).then(() => {
      const context = canvas.current?.getContext('2d');
      if (stale || !context) return;
      context.drawImage(paintCard(color, width, height), 0, 0);
      context.globalAlpha = text.trim() ? 1 : 0.55;
      for (const { image } of paintPlaced(sample, width, height)) context.drawImage(image.canvas, image.x, image.y);
      context.globalAlpha = 1;
    });
    return () => { stale = true; };
  }, [text, sub, color, height]);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const media = value?.color === color ? null : await stillVideo(paintCard(color, even(size.width), even(size.height)), 'Címkártya');
      onSave({ ...draft, text: text.trim(), sub: sub.trim() }, inkOn(color), media);
      dialog.current?.close();
    } catch (problem) {
      setError((problem as Error).message);
      setBusy(false);
    }
  };

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="card-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="card-title">{value ? 'Címkártya módosítása' : 'Címkártya'}</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <canvas ref={canvas} className="title-preview" width={width} height={height} role="img" aria-label="A címkártya előnézete" style={{ aspectRatio: `${width} / ${height}`, width: `min(100%, ${(30 * width) / height}dvh)` }} />
      <form className="title-form" onSubmit={(e) => { e.preventDefault(); if (text.trim() && !busy) void save(); }}>
        <label className="field"><span>Szöveg</span><input type="text" value={text} maxLength={60} placeholder="Második rész" onChange={(e) => setDraft({ ...draft, text: e.target.value })} /></label>
        <label className="field"><span>Kisebb sor alatta</span><input type="text" value={sub} maxLength={80} placeholder="Nem kötelező" onChange={(e) => setDraft({ ...draft, sub: e.target.value })} /></label>
        <fieldset className="swatches">
          <legend>A lap színe</legend>
          {CARD_COLORS.map(([hex, name]) => <button type="button" key={hex} aria-label={name} aria-pressed={color === hex} style={{ background: hex }} onClick={() => setDraft({ ...draft, color: hex })} />)}
        </fieldset>
        <fieldset className="sizes">
          <legend>Meddig látszik</legend>
          {LENGTHS.map((s) => <button type="button" key={s} aria-pressed={length === s} onClick={() => setDraft({ ...draft, length: s })}>{s} mp</button>)}
        </fieldset>
        {error && <Trouble text={error} />}
        <div className="title-actions">
          {value && <button type="button" className="btn big" disabled={busy} onClick={() => { onRemove(); dialog.current?.close(); }}><Icon name="trash" />Törlés</button>}
          <button type="submit" className="btn primary big" disabled={busy || !text.trim()}><Icon name="check" />{busy ? 'Készül…' : value ? 'Kész' : place}</button>
        </div>
      </form>
    </dialog>
  );
}
