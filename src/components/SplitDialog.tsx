import { useEffect, useRef, useState } from 'react';
import type { SplitJob } from '../export/run';
import { formatTime } from '../model/format';
import { LAYOUTS, type SplitLayout } from '../model/split';
import type { Clip, Source } from '../model/types';
import { asPicture, readPhoto, type Picture } from '../picture/inserts';
import { drawSplit } from '../picture/split';
import { thumbnailFrame } from '../picture/thumbnail';
import { Icon } from './icons';
import { RenderDialog } from './RenderDialog';

interface Props {
  clip: Clip;
  source: Source;
  onRead: (file: File) => Promise<Source>;
  onRender: (split: SplitJob, signal: AbortSignal, onProgress: (ratio: number) => void) => Promise<void>;
  onClose: () => void;
}

interface Chosen {
  media: Source;
  start: number;
}

const INDEX = ['', 'Második', 'Harmadik', 'Negyedik'];

/** Osztott képernyő: a darab mellé még egy–három videó vagy fotó, vagy előtte-utána csúszka. */
export function SplitDialog({ clip, source, onRead, onRender, onClose }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [layout, setLayout] = useState<SplitLayout>('side');
  const [others, setOthers] = useState<(Chosen | null)[]>([null, null, null]);
  const [asked, setAsked] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [pictures, setPictures] = useState<(Picture | null)[]>([null, null, null, null]);
  const length = clip.out - clip.in;
  const count = LAYOUTS.find(({ id }) => id === layout)!.cells - 1;
  const chosen = others.slice(0, count);

  const show = (index: number, picture: Promise<Picture>) => picture.then(
    (ready) => setPictures((old) => old.map((p, i) => (i === index ? ready : p))), () => setProblem('Ezt a képkockát nem sikerült megnyitni.'));
  const frameOf = async (from: Source, time: number): Promise<Picture> => {
    if (from.still) return readPhoto(from.file);
    const frame = await thumbnailFrame(from, Math.min(time, from.duration - 0.05), 640);
    return asPicture(frame, frame.width, frame.height);
  };
  useEffect(() => void show(0, frameOf(source, clip.in + Math.min(1, length / 4))), [source, clip]);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    Object.assign(el, { width: 640, height: Math.round((640 * source.height) / source.width / 2) * 2 });
    drawSplit(el.getContext('2d')!, layout, pictures, Math.min(8, Math.max(2, length)) * 0.27, length, el.width, el.height);
  }, [layout, pictures]);

  const pick = async (file: File) => {
    setProblem(null);
    try {
      const media = await onRead(file);
      if (media.sound) throw new Error('Videót vagy fotót válassz, ne hangfájlt.');
      setOthers((old) => old.map((o, i) => (i === asked ? { media, start: 0 } : o)));
      void show(asked + 1, frameOf(media, 0));
    } catch (error) {
      setProblem((error as Error).message);
    }
  };
  const move = (index: number, start: number) => {
    setOthers((old) => old.map((o, i) => (i === index && o ? { ...o, start } : o)));
    void show(index + 1, frameOf(others[index]!.media, start));
  };

  return (
    <RenderDialog title="Osztott képernyő" action="Összerakom" disabled={chosen.some((o) => !o)} onClose={onClose}
      note={`A kijelölt ${formatTime(length)} hosszú darab és a többi kép egy közös képre kerül. Végig a te videód hangja szól.`}
      run={(signal, onProgress) => onRender({ layout, cells: chosen.map((o) => ({ file: o!.media.file, still: !!o!.media.still, start: o!.start })) }, signal, onProgress)}>
      <canvas ref={canvas} className="view-canvas" role="img" aria-label="Így fog kinézni" />
      {problem && <p className="error" role="alert">{problem}</p>}
      <fieldset className="sizes corners">
        <legend>Elrendezés</legend>
        {LAYOUTS.map(({ id, name }) => <button type="button" key={id} aria-pressed={layout === id} onClick={() => setLayout(id)}>{name}</button>)}
      </fieldset>
      <input ref={picker} type="file" accept="image/*,video/*,.mkv" hidden data-testid="split-input" onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) void pick(file);
      }} />
      <ul className="split-cells" aria-label="Képek">
        {chosen.map((cell, i) => (
          <li key={i}>
            <div><strong>{layout === 'slider' ? 'Utána' : `${INDEX[i + 1]} kép`}</strong><span>{cell ? cell.media.name : 'Még nincs kiválasztva'}</span></div>
            <button type="button" className="choice" onClick={() => { setAsked(i); picker.current?.click(); }}><Icon name="insert" size={18} />{cell ? 'Másik' : 'Kiválasztom'}</button>
            {cell && !cell.media.still && cell.media.duration > 0.5 && (
              <label className="slide"><span>Innen induljon</span>
                <input type="range" min={0} max={Math.max(0, cell.media.duration - 0.2)} step={0.05} value={cell.start} aria-label={`${INDEX[i + 1]} kép kezdete`} aria-valuetext={formatTime(cell.start)} onChange={(e) => move(i, Number(e.target.value))} />
                <strong>{formatTime(cell.start)}</strong></label>
            )}
          </li>
        ))}
      </ul>
      <p className="note">{layout === 'slider' ? 'Ugyanarról a helyről készült két felvételhez: a vonal végigmegy a képen, balra a mostani, jobbra a másik látszik.' : 'A képeknek a közepe látszik. Ha valamelyik videó rövidebb, az utolsó kockája áll ki.'}</p>
    </RenderDialog>
  );
}
