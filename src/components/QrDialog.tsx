import { useEffect, useRef, useState } from 'react';
import { formatTime } from '../model/format';
import type { PlacedTitle, Spot, TitleLook } from '../model/titles';
import type { Source } from '../model/types';
import { paintPlaced, usualSpot, loadTitleFonts } from '../picture/titles';
import { qrSize } from '../picture/labels';
import { Icon } from './icons';
import { useDrag } from './useDrag';
import { useStage } from './useStage';

interface Draft extends TitleLook {
  length: number;
}
interface Props {
  value: Draft | null;
  at: number;
  /** Innen a videó végéig ennyi van hátra. */
  left: number;
  frame: { source: Source; time: number };
  size: { width: number; height: number };
  onSave: (draft: Draft) => void;
  onRemove: () => void;
  onClose: () => void;
}

const LENGTHS = [5, 8, 15];
const SCALES = [[0.8, 'Kicsi'], [1, 'Közepes'], [1.4, 'Nagy']] as const;
/** Ennél több négyzetből álló kód a képernyőről már nehezen olvasható. */
const DENSE = 37;

/** A begépelt cím elé odateszi a https://-t, ha az ember lehagyta. */
export const asLink = (text: string) => {
  const clean = text.trim();
  return /^[\w-]+(\.[\w-]+)+([/?#].*)?$/.test(clean) ? `https://${clean}` : clean;
};

/** QR-kód a képen, hogy a néző a telefonjával megnyithassa a linket. */
export function QrDialog({ value, at, left, frame, size, onSave, onRemove, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [draft, setDraft] = useState<Draft>(value ?? { style: 'qr', text: '', sub: 'Olvasd be a telefonoddal', color: '#ffffff', length: 8 });
  const [fonts, setFonts] = useState(0);
  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => { void loadTitleFonts([draft]).then(() => setFonts((n) => n + 1)); }, [draft.sub]);
  const link = asLink(draft.text);
  const dots = qrSize(link || 'https://youtube.com/@csatornad');
  const sample: PlacedTitle = { from: 0, to: draft.length, title: { ...draft, text: link || 'https://youtube.com/@csatornad', id: 'minta', sourceId: '', time: 0 } };
  const { width, height } = useStage(canvas, frame, size, (context) => {
    context.globalAlpha = link ? 1 : 0.55;
    for (const { image } of paintPlaced(sample, width, height)) context.drawImage(image.canvas, image.x, image.y);
    context.globalAlpha = 1;
  }, [link, draft.sub, draft.spot, fonts]);
  const spotNow = (): Spot => draft.spot ?? usualSpot(sample, width, height);
  const drag = useDrag(dots && fonts ? spotNow : null, (spot) => setDraft((old) => ({ ...old, spot })));
  const scale = draft.spot?.scale ?? 1;
  const lengths = [...LENGTHS.filter((s) => s < left), left];

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="qr-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="qr-title">QR-kód</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <canvas ref={canvas} className="title-preview" width={width} height={height} role="img" aria-label="A QR-kód előnézete" {...drag} style={{ ...drag.style, aspectRatio: `${width} / ${height}`, width: `min(100%, ${(28 * width) / height}dvh)` }} />
      <p className="note">A kódot az előnézeten odébb húzhatod.</p>
      <form className="title-form" onSubmit={(e) => { e.preventDefault(); if (link && dots) { onSave({ ...draft, text: link }); dialog.current?.close(); } }}>
        <label className="field"><span>Link</span><input type="text" inputMode="url" autoCapitalize="off" autoCorrect="off" value={draft.text} maxLength={400} placeholder="youtube.com/@csatornad" onChange={(e) => setDraft({ ...draft, text: e.target.value })} /></label>
        <label className="field"><span>Sor a kód alatt</span><input type="text" value={draft.sub} maxLength={40} placeholder="Nem kötelező" onChange={(e) => setDraft({ ...draft, sub: e.target.value })} /></label>
        <fieldset className="sizes">
          <legend>Méret</legend>
          {SCALES.map(([s, name]) => <button type="button" key={s} aria-pressed={scale === s} onClick={() => setDraft({ ...draft, spot: { ...spotNow(), scale: s } })}>{name}</button>)}
        </fieldset>
        <fieldset className="sizes">
          <legend>Meddig látszik</legend>
          {lengths.map((s) => <button type="button" key={s} aria-pressed={Math.abs(draft.length - s) < 0.05} onClick={() => setDraft({ ...draft, length: s })}>{s === left ? 'A végéig' : `${s} mp`}</button>)}
        </fieldset>
        {link && fonts > 0 && dots === null && <p className="error" role="alert">Ez a link túl hosszú egy QR-kódhoz.</p>}
        {link && dots !== null && dots > DENSE && <p className="note">Hosszú link, ezért sűrű a kód: telefonon nézve nehezen olvasható. Rövidebb linkkel vagy nagyobb mérettel biztosabb.</p>}
        {draft.length < 5 && <p className="note">Legalább 5 másodperc kell, hogy elővegyék a telefonjukat.</p>}
        <div className="title-actions">
          {value && <button type="button" className="btn big" onClick={() => { onRemove(); dialog.current?.close(); }}><Icon name="trash" />Törlés</button>}
          <button type="submit" className="btn primary big" disabled={!link || dots === null}><Icon name="check" />{value ? 'Kész' : `Beteszem ide: ${formatTime(at)}`}</button>
        </div>
      </form>
    </dialog>
  );
}
