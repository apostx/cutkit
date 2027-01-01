import { useEffect, useRef, useState } from 'react';
import { copyTargets, type Setting } from '../model/copy';
import { formatSpeed } from '../model/format';
import { gainOf, speedOf } from '../model/timeline';
import type { Clip, Source } from '../model/types';
import { isWhole } from '../model/view';
import { Icon } from './icons';

interface Props {
  clips: readonly Clip[];
  index: number;
  source: Source;
  onCopy: (settings: Setting[], sameSource: boolean) => void;
  onClose: () => void;
}

/** Egy darab beállításai a többire is. */
export function CopyDialog({ clips, index, source, onCopy, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const clip = clips[index];
  const options: [Setting, string, string, boolean][] = [
    ['view', 'Szintezés és körbevágás', isWhole(clip.view) ? 'Ezen a darabon nincs.' : `${clip.view!.zoom.toLocaleString('hu', { maximumFractionDigits: 2 })}× közelítés, ${clip.view!.tilt.toLocaleString('hu', { maximumFractionDigits: 1 })}° dőlés`, !isWhole(clip.view)],
    ['gain', 'Hangerő', `${Math.round(gainOf(clip) * 100)}%`, gainOf(clip) !== 1],
    ['speed', 'Sebesség', formatSpeed(speedOf(clip)), speedOf(clip) !== 1],
    ['muted', 'Némítás', clip.muted ? 'Némítva' : 'Szól', clip.muted],
  ];
  const [settings, setSettings] = useState<Setting[]>(() => options.filter(([, , , own]) => own).map(([id]) => id));
  const [sameSource, setSameSource] = useState(false);
  useEffect(() => dialog.current?.showModal(), []);
  const count = copyTargets(clips, index, sameSource).length;
  const narrower = copyTargets(clips, index, true).length;
  const everywhere = copyTargets(clips, index, false).length;

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="copy-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="copy-title">Beállítás átvitele</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <p className="note">A kijelölt, {index + 1}. darab beállításai kerülnek a többire. Jelöld be, mit vigyek át.</p>
      {options.map(([id, name, about]) => (
        <label className="check" key={id}>
          <input type="checkbox" checked={settings.includes(id)} onChange={(e) => setSettings(e.target.checked ? [...settings, id] : settings.filter((s) => s !== id))} />
          <span><strong>{name}</strong><span>{about}</span></span>
        </label>
      ))}
      {narrower > 0 && narrower < everywhere && (
        <fieldset className="sizes">
          <legend>Melyik darabokra</legend>
          <button type="button" aria-pressed={!sameSource} onClick={() => setSameSource(false)}>Mindre ({everywhere})</button>
          <button type="button" aria-pressed={sameSource} title={source.name} onClick={() => setSameSource(true)}>Ugyanebből a felvételből ({narrower})</button>
        </fieldset>
      )}
      <button type="button" className="btn primary big" disabled={settings.length === 0 || count === 0} onClick={() => { onCopy(settings, sameSource); dialog.current?.close(); }}><Icon name="check" />Átviszem {count} darabra</button>
    </dialog>
  );
}
