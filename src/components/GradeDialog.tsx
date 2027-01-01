import { useEffect, useRef, useState } from 'react';
import { matchTone, measureTone, type Tone } from '../model/grade';
import type { Clip, Source } from '../model/types';
import { NEUTRAL } from '../picture/correction';
import { PictureRenderer, WHOLE } from '../picture/renderer';
import { thumbnailFrame } from '../picture/thumbnail';
import { Icon } from './icons';

export type Grades = Readonly<Record<string, readonly number[]>>;

interface Props {
  clips: readonly Clip[];
  /** A videóban szereplő felvételek, az intró és az outró nélkül. */
  footage: Source[];
  value: Grades;
  onSave: (grades: Grades) => void;
  onClose: () => void;
}

interface Look {
  tone: Tone | null;
  picture: OffscreenCanvas;
}

/** Felvételenként ennyi kockából mérünk, a videóban használt részekből. */
const SAMPLES = 8;
const PARTS = [[1, 'Teljesen'], [0.6, 'Félig']] as const;

/** Egyenletesen elosztott időpontok a felvétel használt részeiben. */
function sampleTimes(clips: readonly Clip[], sourceId: string): number[] {
  const used = clips.filter((c) => c.sourceId === sourceId && !c.fixed);
  const total = used.reduce((sum, c) => sum + c.out - c.in, 0);
  return Array.from({ length: SAMPLES }, (_, i) => {
    let at = ((i + 0.5) / SAMPLES) * total;
    for (const c of used) {
      if (at < c.out - c.in) return c.in + at;
      at -= c.out - c.in;
    }
    return used[0].in;
  });
}

/** Két kamera vagy két nap felvételei egyforma színűek lesznek: egyet mintának választ, a többi ahhoz igazodik. */
export function GradeDialog({ clips, footage, value, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [looks, setLooks] = useState<ReadonlyMap<string, Look> | null>(null);
  const [model, setModel] = useState(() => footage.find(({ id }) => !value[id])?.id ?? footage[0].id);
  const [strength, setStrength] = useState<number>(1);
  const [problem, setProblem] = useState<string | null>(null);
  const first = useRef({ clips, footage });

  useEffect(() => {
    dialog.current?.showModal();
    let stale = false;
    (async () => {
      const found = new Map<string, Look>();
      for (const source of first.current.footage) {
        const times = sampleTimes(first.current.clips, source.id);
        const pixels: Uint8ClampedArray[] = [];
        for (const time of times) {
          if (stale) return;
          const small = await thumbnailFrame(source, time, 96);
          pixels.push(small.getContext('2d')!.getImageData(0, 0, small.width, small.height).data);
        }
        found.set(source.id, { tone: measureTone(pixels), picture: await thumbnailFrame(source, times[SAMPLES >> 1], 480) });
      }
      if (!stale) setLooks(found);
    })().catch(() => { if (!stale) setProblem('Az egyik felvétel képeit nem sikerült megnyitni.'); });
    return () => { stale = true; };
  }, []);

  const target = looks?.get(model)?.tone;
  const grades: Grades = Object.fromEntries(footage.flatMap(({ id }) => {
    const tone = looks?.get(id)?.tone;
    return id === model || !tone || !target ? [] : [[id, matchTone(tone, target, strength)]];
  }));
  const key = JSON.stringify(grades);
  useEffect(() => {
    if (!looks) return;
    for (const canvas of list.current?.querySelectorAll('canvas') ?? []) {
      const { picture } = looks.get(canvas.dataset.source!)!;
      Object.assign(canvas, { width: picture.width, height: picture.height });
      const matrix = canvas.dataset.after ? grades[canvas.dataset.source!] : undefined;
      const context = canvas.getContext('2d')!;
      if (!matrix) {
        context.drawImage(picture, 0, 0);
        continue;
      }
      try {
        const renderer = new PictureRenderer(picture.width, picture.height);
        context.drawImage(renderer.draw(picture, NEUTRAL, WHOLE, { id: '', name: '', matrix }), 0, 0);
        renderer.close();
      } catch (error) {
        setProblem((error as Error).message);
      }
    }
  }, [looks, key]);

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="grade-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="grade-title">Felvételek összeszínezése</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      {problem && <p className="error" role="alert">{problem}</p>}
      {!looks ? !problem && <p className="note">Megnézem a felvételek színeit…</p> : (
        <>
          <p className="note">Koppints arra, amelyiknek a színei tetszenek: a többi ahhoz igazodik. Akkor jó, ha hasonló helyen vagy fényben készültek.</p>
          <ul className="grades" ref={list} aria-label="Felvételek">
            {footage.map(({ id, name }) => (
              <li key={id}>
                <button type="button" aria-pressed={id === model} onClick={() => setModel(id)}>
                  <canvas data-source={id} />
                  {id !== model && <><Icon name="right" size={20} /><canvas data-source={id} data-after="1" /></>}
                  <span><strong>{name}</strong>{id === model ? 'Ez a minta' : grades[id] ? 'Előtte, utána' : 'Ennek a színeit nem tudtam megmérni'}</span>
                </button>
              </li>
            ))}
          </ul>
          <fieldset className="sizes">
            <legend>Mennyire igazodjon</legend>
            {PARTS.map(([amount, label]) => <button type="button" key={amount} aria-pressed={strength === amount} onClick={() => setStrength(amount)}>{label}</button>)}
          </fieldset>
          <p className="note">Mentéskor a teljes videót újra kell kódolni.</p>
        </>
      )}
      <div className="title-actions">
        {Object.keys(value).length > 0 && <button type="button" className="btn big" onClick={() => { onSave({}); dialog.current?.close(); }}><Icon name="trash" />Eredeti színek</button>}
        <button type="button" className="btn primary big" disabled={!looks || Object.keys(grades).length === 0} onClick={() => { onSave(grades); dialog.current?.close(); }}><Icon name="check" />Beállítom</button>
      </div>
    </dialog>
  );
}
