import { useEffect, useRef, useState } from 'react';
import { formatTime } from '../model/format';
import { DEFAULT_COLOR, TITLE_COLORS, TITLE_LENGTHS, type TitleLook, type TitleStyle } from '../model/titles';
import type { Source } from '../model/types';
import { thumbnailFrame } from '../picture/thumbnail';
import { MOST_ROWS, rowsOf } from '../picture/stickers';
import { loadTitleFonts, paintTitle } from '../picture/titles';
import { Icon } from './icons';
import { useTitlePreview } from './useStage';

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

const STYLES: [TitleStyle, string][] = [['name', 'Névtábla'], ['big', 'Nagy cím'], ['list', 'Lista'], ['count', 'Számláló']];
const COUNTS = [3, 5, 10];
const SAMPLE: Partial<Record<TitleStyle, string>> = { name: 'Kovács Anna', big: 'Első fejezet', list: 'Első dolog\nMásodik dolog\nHarmadik dolog' };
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

  const moving = draft.style === 'list' || draft.style === 'count';
  const shown = draft.text.trim() ? draft : { ...draft, text: SAMPLE[draft.style] ?? '3', sub: draft.style === 'name' ? 'túravezető' : draft.sub };
  const live = useRef<HTMLCanvasElement>(null);
  const { width, height } = useTitlePreview(live, shown, draft.length, frame, size);
  useEffect(() => {
    let stale = false;
    void loadTitleFonts([shown]).then(() => {
      const context = canvas.current?.getContext('2d');
      if (stale || !context || moving) return;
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
  }, [picture, height, moving, shown.style, shown.text, shown.sub, shown.color]);

  const restyle = (style: TitleStyle) => setDraft((old) => ({
    ...old, style, color: old.color === usual(old.style) ? usual(style) : old.color,
    // A számláló szövege egy szám, máshol annak nincs értelme; a lista soronként kap időt.
    ...(style === 'count' ? { text: '3', length: 3 } : old.style === 'count' ? { text: '', length: 5 } : {}),
    ...(style === 'list' && old.length < 8 && { length: 8 }),
  }));

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="title-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="title-title">{value ? 'Cím módosítása' : 'Új cím'}</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      {moving && <canvas ref={live} className="title-preview" width={width} height={height} role="img" aria-label="A cím előnézete" style={{ aspectRatio: `${width} / ${height}`, width: `min(100%, ${(24 * width) / height}dvh)` }} />}
      {!moving && <canvas ref={canvas} className="title-preview" width={width} height={height} role="img" aria-label="A cím előnézete"
        style={{ aspectRatio: `${width} / ${height}`, width: `min(100%, ${(24 * width) / height}dvh)` }} />}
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
        {draft.style === 'count' && (
          <fieldset className="sizes">
            <legend>Honnan számoljon vissza</legend>
            {COUNTS.map((n) => <button type="button" key={n} aria-pressed={draft.text === String(n)} onClick={() => setDraft({ ...draft, text: String(n), length: n })}>{n}</button>)}
          </fieldset>
        )}
        {draft.style === 'list' && (
          <>
            <label className="field">
              <span>A lista címe</span>
              <input type="text" value={draft.sub} maxLength={40} placeholder="Nem kötelező" onChange={(e) => setDraft({ ...draft, sub: e.target.value })} />
            </label>
            <label className="field">
              <span>Soronként egy pont</span>
              <textarea rows={4} value={draft.text} maxLength={300} placeholder={'Első dolog\nMásodik dolog'} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
            </label>
            {rowsOf(draft.text) > MOST_ROWS && <p className="error" role="alert">Legfeljebb {MOST_ROWS} sor fér ki egyszerre.</p>}
          </>
        )}
        {(draft.style === 'name' || draft.style === 'big') && <label className="field">
          <span>Szöveg</span>
          <input type="text" value={draft.text} maxLength={60} placeholder={draft.style === 'name' ? 'Például a neved' : 'Pár szó'}
            onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
        </label>}
        {draft.style === 'name' && (
          <label className="field">
            <span>Második sor</span>
            <input type="text" value={draft.sub} maxLength={60} placeholder="Nem kötelező" onChange={(e) => setDraft({ ...draft, sub: e.target.value })} />
          </label>
        )}
        <div className="title-row">
          {draft.style !== 'count' && <fieldset className="sizes">
            <legend>Meddig látszik</legend>
            {(draft.style === 'list' ? [5, 8, 15] : TITLE_LENGTHS).map((length) => (
              <button type="button" key={length} aria-pressed={draft.length === length} onClick={() => setDraft({ ...draft, length })}>{length} mp</button>
            ))}
          </fieldset>}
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
