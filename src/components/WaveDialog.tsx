import { useEffect, useRef, useState } from 'react';
import { TITLE_COLORS } from '../model/titles';
import type { Source } from '../model/types';
import type { SoundWave } from '../model/wave';
import { drawWave } from '../picture/wave';
import { Icon } from './icons';
import { useStage } from './useStage';

interface Props {
  value: SoundWave | null;
  frame: { source: Source; time: number };
  size: { width: number; height: number };
  /** A videó hangereje és a mostani hely: az előnézet is az igazi hangra mozog. */
  levels: Uint8Array | null;
  time: number;
  onSave: (wave: SoundWave | null) => void;
  onClose: () => void;
}

const PLACES = [['bottom', 'Alul'], ['middle', 'Középen'], ['top', 'Felül']] as const;
const SAMPLE = Uint8Array.from({ length: 60 }, (_, i) => 90 + 80 * Math.sin(i * 0.9) + 70 * Math.sin(i * 0.37));

/** Hanghullám a képen, ami a beszéddel együtt mozog. */
export function WaveDialog({ value, frame, size, levels, time, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [draft, setDraft] = useState<SoundWave>(value ?? { color: '#ffffff', place: 'bottom' });
  useEffect(() => dialog.current?.showModal(), []);
  const { width, height } = useStage(canvas, frame, size, (context) => {
    const loud = levels?.some((v) => v > 40);
    drawWave(context, draft, loud ? levels! : SAMPLE, loud ? Math.max(1, time) : 1.4, width, height);
  }, [draft, levels]);

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="wave-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="wave-title">Mozgó hanghullám</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <canvas ref={canvas} className="title-preview" width={width} height={height} role="img" aria-label="Előnézet" style={{ aspectRatio: `${width} / ${height}`, width: `min(100%, ${(28 * width) / height}dvh)` }} />
      <fieldset className="sizes">
        <legend>Hol legyen</legend>
        {PLACES.map(([place, name]) => <button type="button" key={place} aria-pressed={draft.place === place} onClick={() => setDraft({ ...draft, place })}>{name}</button>)}
      </fieldset>
      <fieldset className="swatches">
        <legend>Szín</legend>
        {TITLE_COLORS.map(([hex, name]) => <button type="button" key={hex} aria-label={name} aria-pressed={draft.color === hex} style={{ background: hex }} onClick={() => setDraft({ ...draft, color: hex })} />)}
      </fieldset>
      <p className="note">A videó saját hangjára mozog, a zenére nem. Ha felirat is lesz a képen, tedd középre vagy felülre. Mentéskor minden képkockát újra kell kódolni.</p>
      <div className="title-actions">
        {value && <button type="button" className="btn big" onClick={() => { onSave(null); dialog.current?.close(); }}><Icon name="trash" />Törlés</button>}
        <button type="button" className="btn primary big" onClick={() => { onSave(draft); dialog.current?.close(); }}><Icon name="check" />Kész</button>
      </div>
    </dialog>
  );
}
