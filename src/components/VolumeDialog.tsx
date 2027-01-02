import { useEffect, useRef, useState } from 'react';
import { gainOf } from '../model/timeline';
import type { Clip } from '../model/types';
import { Icon } from './icons';

interface Props {
  clip: Clip;
  name: string;
  /** Több darab is van, tehát van értelme mindre érvényesíteni. */
  several: boolean;
  onGain: (gain: number, fadeIn: number, fadeOut: number, all: boolean) => void;
  onClose: () => void;
}

const FADES = [0, 0.5, 1, 2, 4];

/** Egy darab hangereje. A csúszka közepe az eredeti, felfelé háromszorosáig erősít. */
export function VolumeDialog({ clip, name, several, onGain, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const before = Math.round(gainOf(clip) * 100);
  const [percent, setPercent] = useState(before);
  const [fades, setFades] = useState<[number, number]>([clip.fadeIn ?? 0, clip.fadeOut ?? 0]);
  const [rise, sink] = fades;
  useEffect(() => dialog.current?.showModal(), []);
  const same = percent === before && rise === (clip.fadeIn ?? 0) && sink === (clip.fadeOut ?? 0);
  const apply = (all: boolean) => {
    onGain(percent / 100, rise, sink, all);
    dialog.current?.close();
  };
  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="volume-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="volume-title">Hangerő</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <label className="slide">
        <span>{name}</span>
        <input type="range" aria-label="Hangerő" min={0} max={300} step={5} value={percent} aria-valuetext={`${percent}%`} onChange={(e) => setPercent(Number(e.target.value))} />
        <strong>{percent}%</strong>
      </label>
      <p className="note">{percent === 0 ? 'Ez a darab néma lesz.' : percent === 100 ? 'Ez az eredeti hangerő.' : percent > 150 ? 'Ekkora erősítésnél a zaj is hangosabb lesz. Ha az egész videó halk, a Mentésnél az Egyenletes hangerő jobb megoldás.' : 'Csak erre a darabra érvényes. Ha egy részét halkítanád, előbb vágd ketté az elején és a végén.'}</p>
      {([['Felerősödik az elején', 0], ['Elhalkul a végén', 1]] as const).map(([label, side]) => (
        <fieldset className="sizes" key={label}>
          <legend>{label}</legend>
          {FADES.map((s) => <button type="button" key={s} aria-pressed={fades[side] === s} onClick={() => setFades(side === 0 ? [s, sink] : [rise, s])}>{s === 0 ? 'Nem' : `${s.toLocaleString('hu')} mp`}</button>)}
        </fieldset>
      ))}
      <div className="title-actions">
        {several && <button type="button" className="btn big" onClick={() => apply(true)}>Mindegyik darabra</button>}
        <button type="button" className="btn primary big" disabled={same} onClick={() => apply(false)}><Icon name="check" />Beállítom</button>
      </div>
    </dialog>
  );
}
