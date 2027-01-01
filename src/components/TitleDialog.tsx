import { useEffect, useRef, useState } from 'react';
import { formatTime } from '../model/format';
import { DEFAULT_COLOR, TITLE_COLORS, TITLE_LENGTHS, type TitleLook, type TitleStyle } from '../model/titles';
import type { Source } from '../model/types';
import { thumbnailFrame } from '../picture/thumbnail';
import { loadTitleFonts, paintTitle } from '../picture/titles';
import { Icon } from './icons';

export interface TitleDraft extends TitleLook {
  length: number;
}

interface Props {
  /** Meglévő cím szerkesztése, vagy null, ha új. */
  value: TitleDraft | null;
  /** Hol jelenik meg a kész videóban. */
  at: number;
  /** A mintakép: a felvétel és a helye. */
  frame: { source: Source; time: number };
  /** A kész videó képaránya. */
  size: { width: number; height: number };
  /** A legutóbb választott színek; új címnél ezzel indul. */
  colors: Partial<Record<TitleStyle, string>>;
  onSave: (draft: TitleDraft) => void;
  onRemove: () => void;
  onClose: () => void;
}

const STYLES: [TitleStyle, string][] = [['name', 'Névtábla'], ['big', 'Nagy cím']];
const EMPTY: TitleDraft = { style: 'name', text: '', sub: '', color: DEFAULT_COLOR.name, length: 5 };

export function TitleDialog({ value, at, frame, size, colors, onSave, onRemove, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [draft, setDraft] = useState<TitleDraft>(value ?? { ...EMPTY, color: colors.name ?? EMPTY.color });
  const usual = (style: TitleStyle) => colors[style] ?? DEFAULT_COLOR[style];
  const [picture, setPicture] = useState<OffscreenCanvas | null>(null);
  useEffect(() => dialog.current?.showModal(), []);

  useEffect(() => {
    let stale = false;
    // Kép nélkül is szerkeszthető, akkor üres háttéren látszik a szöveg.
    thumbnailFrame(frame.source, frame.time, 960).then((found) => { if (!stale) setPicture(found); }, () => {});
    return () => { stale = true; };
  }, [frame.source, frame.time]);

  const width = 960;
  const height = Math.round((960 * size.height) / size.width / 2) * 2;
  const shown = draft.text.trim() ? draft : { ...draft, text: draft.style === 'name' ? 'Kovács Anna' : 'Első fejezet', sub: draft.style === 'name' ? 'túravezető' : '' };
  useEffect(() => {
    let stale = false;
    void loadTitleFonts([shown]).then(() => {
      const context = canvas.current?.getContext('2d');
      if (stale || !context) return;
      context.fillStyle = '#0d151b';
      context.fillRect(0, 0, width, height);
      if (picture) {
        const scale = Math.min(width / picture.width, height / picture.height);
        const [w, h] = [picture.width * scale, picture.height * scale];
        context.drawImage(picture, (width - w) / 2, (height - h) / 2, w, h);
      }
      const { canvas: text, x, y } = paintTitle(shown, width, height);
      context.globalAlpha = draft.text.trim() ? 1 : 0.55;
      context.drawImage(text, x, y);
      context.globalAlpha = 1;
    });
    return () => { stale = true; };
  }, [picture, height, shown.style, shown.text, shown.sub, shown.color]);

  const restyle = (style: TitleStyle) => setDraft((old) => ({
    ...old, style, color: old.color === usual(old.style) ? usual(style) : old.color,
  }));

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="title-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="title-title">{value ? 'Cím módosítása' : 'Új cím'}</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <canvas ref={canvas} className="title-preview" width={width} height={height} role="img" aria-label="A cím előnézete"
        style={{ aspectRatio: `${width} / ${height}`, width: `min(100%, ${(24 * width) / height}dvh)` }} />
      <form className="title-form" onSubmit={(e) => {
        e.preventDefault();
        if (!draft.text.trim()) return;
        onSave(draft);
        dialog.current?.close();
      }}>
        <fieldset className="sizes">
          <legend>Stílus</legend>
          {STYLES.map(([id, label]) => (
            <button type="button" key={id} aria-pressed={draft.style === id} onClick={() => restyle(id)}>{label}</button>
          ))}
        </fieldset>
        <label className="field">
          <span>Szöveg</span>
          <input type="text" value={draft.text} maxLength={60} placeholder={draft.style === 'name' ? 'Például a neved' : 'Pár szó'}
            onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
        </label>
        {draft.style === 'name' && (
          <label className="field">
            <span>Második sor</span>
            <input type="text" value={draft.sub} maxLength={60} placeholder="Nem kötelező" onChange={(e) => setDraft({ ...draft, sub: e.target.value })} />
          </label>
        )}
        <div className="title-row">
          <fieldset className="sizes">
            <legend>Meddig látszik</legend>
            {TITLE_LENGTHS.map((length) => (
              <button type="button" key={length} aria-pressed={draft.length === length} onClick={() => setDraft({ ...draft, length })}>{length} mp</button>
            ))}
          </fieldset>
          <fieldset className="swatches">
            <legend>Szín</legend>
            {TITLE_COLORS.map(([color, name]) => (
              <button type="button" key={color} aria-label={name} aria-pressed={draft.color === color} style={{ background: color }}
                onClick={() => setDraft({ ...draft, color })} />
            ))}
          </fieldset>
        </div>
        <div className="sheet-foot">
          <div className="title-actions">
            {value && <button type="button" className="btn big" onClick={() => { onRemove(); dialog.current?.close(); }}><Icon name="trash" />Törlés</button>}
            <button type="submit" className="btn primary big" disabled={!draft.text.trim()}><Icon name="check" />{value ? 'Kész' : `Beteszem ide: ${formatTime(at)}`}</button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
