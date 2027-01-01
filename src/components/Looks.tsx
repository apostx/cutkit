import { createContext, useEffect, useRef, useState } from 'react';
import { PLAIN_TINT, combineGrades, type Tint } from '../model/grade';
import { LOOKS, lookOf, svgMatrix } from '../model/looks';
import type { Clip, Source } from '../model/types';
import { NEUTRAL } from '../picture/correction';
import { PictureRenderer, WHOLE } from '../picture/renderer';
import { thumbnailFrame } from '../picture/thumbnail';
import { drawView } from '../picture/view';
import { Icon } from './icons';

/** A videó színstílusa; a kis lejátszók is ebből tudják. */
export const LookContext = createContext<Tint>(PLAIN_TINT);

/** A stílusok CSS-szűrőként: ugyanaz a számítás, mint a mentésben. Egyszer kell az oldalon lennie. */
export function LookFilters({ tint: { look, grades } }: { tint: Tint }) {
  const style = lookOf(look);
  return (
    <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute' }}>
      {LOOKS.map((look) => (
        <filter key={look.id} id={`look-${look.id}`} colorInterpolationFilters="sRGB"><feColorMatrix type="matrix" values={svgMatrix(look)} /></filter>
      ))}
      {Object.entries(grades).map(([id, grade]) => (
        <filter key={id} id={`grade-${id}`} colorInterpolationFilters="sRGB"><feColorMatrix type="matrix" values={svgMatrix({ id, name: '', matrix: style ? combineGrades(style.matrix, grade) : grade })} /></filter>
      ))}
    </svg>
  );
}

interface Props {
  clip: Clip;
  source: Source;
  /** A mintának használt kocka, a felvétel idejében. */
  time: number;
  value: string | null;
  onLook: (id: string | null) => void;
  onClose: () => void;
}

/** Színstílus választása, a saját kép mintáin. */
export function LookDialog({ clip, source, time, value, onLook, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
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
  }, [source, time, clip.view]);

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="look-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="look-title">Színstílus</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <p className="note">Az egész videóra érvényes, az intró és az outró kivételével. Mentéskor minden képkockát újra kell kódolni.</p>
      {failed && <p className="note">A mintákat ez az eszköz nem tudja megmutatni, de a stílus így is választható.</p>}
      <div className="looks" ref={grid}>
        {[{ id: '', name: 'Eredeti' }, ...LOOKS].map(({ id, name }) => (
          <button type="button" key={id} aria-pressed={(value ?? '') === id} onClick={() => { onLook(id || null); dialog.current?.close(); }}>
            <canvas data-look={id} /><span>{name}</span>
          </button>
        ))}
      </div>
    </dialog>
  );
}
