import { useEffect, useRef, useState } from 'react';
import { LOOKS, lookOf, registerLut } from '../model/looks';
import { parseCube, type Lut } from '../model/lut';
import { newId } from '../model/timeline';
import type { Clip, Source } from '../model/types';
import { NEUTRAL } from '../picture/correction';
import { PictureRenderer, WHOLE } from '../picture/renderer';
import { thumbnailFrame } from '../picture/thumbnail';
import { drawView } from '../picture/view';
import { Icon } from './icons';

interface Props {
  clip: Clip;
  source: Source;
  /** A mintának használt kocka, a felvétel idejében. */
  time: number;
  value: string | null;
  /** A legutóbb betöltött színfájl. */
  lut: Lut | null;
  onLook: (id: string | null, lut: Lut | null) => void;
  onClose: () => void;
}

/** Színstílus választása, a saját kép mintáin. */
export function LookDialog({ clip, source, time, value, lut: loaded, onLook, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [failed, setFailed] = useState(false);
  const [lut, setLut] = useState(loaded);
  const [problem, setProblem] = useState<string | null>(null);
  const load = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (file.size > 30e6) throw new Error('Ez a fájl túl nagy ahhoz, hogy színfájl legyen.');
      const next = parseCube(await file.text(), `lut-${newId()}`, file.name.replace(/\.[^.]+$/, ''));
      registerLut(next);
      setLut(next);
      setProblem(null);
    } catch (error) {
      setProblem((error as Error).message);
    }
  };
  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => {
    let stale = false;
    (async () => {
      const frame = await thumbnailFrame(source, time, 320);
      const { width, height } = frame;
      const straight = new OffscreenCanvas(width, height);
      drawView(straight.getContext('2d')!, frame, clip.view, width, height);
      const renderer = new PictureRenderer(width, height);
      for (const canvas of grid.current?.querySelectorAll('canvas') ?? []) {
        if (stale) break;
        Object.assign(canvas, { width, height });
        canvas.getContext('2d')!.drawImage(renderer.draw(straight, NEUTRAL, WHOLE, lookOf(canvas.dataset.look || null)), 0, 0);
      }
      renderer.close();
    })().catch(() => setFailed(true));
    return () => { stale = true; };
  }, [source, time, clip.view, lut]);

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="look-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="look-title">Színstílus</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <p className="note">Az egész videóra érvényes, az intró és az outró kivételével. Mentéskor minden képkockát újra kell kódolni.</p>
      {failed && <p className="note">A mintákat ez az eszköz nem tudja megmutatni, de a stílus így is választható.</p>}
      <div className="looks" ref={grid}>
        {[{ id: '', name: 'Eredeti' }, ...LOOKS, ...(lut ? [lut] : [])].map(({ id, name }) => (
          <button type="button" key={id} aria-pressed={(value ?? '') === id} onClick={() => { onLook(id || null, lut); dialog.current?.close(); }}>
            <canvas data-look={id} /><span>{name}</span>
          </button>
        ))}
      </div>
      {problem && <p className="error" role="alert">{problem}</p>}
      <input ref={picker} type="file" accept=".cube" hidden data-testid="lut-input" onChange={(e) => { void load(e.target.files?.[0]); e.target.value = ''; }} />
      <button type="button" className="choice" onClick={() => picker.current?.click()}><Icon name="look" size={20} />{lut ? 'Másik színfájl (LUT) betöltése' : 'Saját színfájl (LUT) betöltése'}</button>
      <p className="note">A .cube kiterjesztésű színfájlokat ismeri. Vágás közben a lejátszó közelítőleg mutatja, a fenti minta és a kész videó pontos. A naplózott (log) felvételhez való színfájl rendes felvételen túl kontrasztos lesz.</p>
    </dialog>
  );
}
