import { useEffect, useRef, useState } from 'react';
import { formatTime } from '../model/format';
import { clipLength } from '../model/timeline';
import type { Clip, Source } from '../model/types';
import { GrainCleaner, type GrainStrength } from '../picture/grain';
import { reader } from '../media/lazy';
import { RenderDialog } from './RenderDialog';

interface Props {
  clip: Clip;
  source: Source;
  time: number;
  onRender: (grain: GrainStrength, signal: AbortSignal, onProgress: (ratio: number) => void) => Promise<void>;
  onClose: () => void;
}

/** A mintának ennyi kockát játszunk le előtte, mert a tisztítás az előzőekből is merít. */
const BEFORE = 12;
const WIDE = 480;

/** Szemcsés, sötét felvétel tisztítása, a kép közepének nagyított, előtte-utána mintájával. */
export function GrainDialog({ clip, source, time, onRender, onClose }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [strength, setStrength] = useState<GrainStrength>('soft');
  const [crops, setCrops] = useState<OffscreenCanvas[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let stale = false;
    (async () => {
      const { openMedia, fullFrames } = await reader();
      const media = await openMedia(source.file);
      try {
        const from = Math.max(0, time - BEFORE / source.frameRate);
        const [w, h] = [Math.min(WIDE, source.width), Math.min(Math.round((WIDE * 9) / 16), source.height)];
        const found: OffscreenCanvas[] = [];
        for await (const { canvas: frame } of fullFrames(media.video).canvases(from, time + 0.001)) {
          if (stale) return;
          const crop = new OffscreenCanvas(w, h);
          crop.getContext('2d')!.drawImage(frame, (frame.width - w) >> 1, (frame.height - h) >> 1, w, h, 0, 0, w, h);
          found.push(crop);
        }
        if (!stale) setCrops(found);
      } finally {
        media.input.dispose();
      }
    })().catch(() => { if (!stale) setProblem('Ezt a képkockát nem sikerült megnyitni.'); });
    return () => { stale = true; };
  }, [source, time]);
  useEffect(() => {
    const el = canvas.current;
    const last = crops?.[crops.length - 1];
    if (!el || !last) return;
    Object.assign(el, { width: last.width, height: last.height });
    const context = el.getContext('2d')!;
    try {
      const cleaner = new GrainCleaner(last.width, last.height, strength);
      let clean = last;
      for (const crop of crops) clean = cleaner.draw(crop);
      const half = last.width >> 1;
      context.drawImage(last, 0, 0);
      context.drawImage(clean, half, 0, last.width - half, last.height, half, 0, last.width - half, last.height);
      cleaner.close();
      context.fillStyle = '#fff';
      context.fillRect(half - 1, 0, 2, last.height);
    } catch (error) {
      setProblem((error as Error).message);
    }
  }, [crops, strength]);

  return (
    <RenderDialog title="Szemcsés kép tisztítása" action="Megtisztítom" disabled={!crops} onClose={onClose}
      note={`A kijelölt ${formatTime(clipLength(clip))} hosszú darabról tisztított másolat készül. Este vagy kevés fényben vett, „hangyás” képhez való.`}
      run={(signal, onProgress) => onRender(strength, signal, onProgress)}>
      <figure className="grain">
        <canvas ref={canvas} className="view-canvas" role="img" aria-label="A kép közepe nagyítva, balra az eredeti, jobbra a tisztított" />
        <figcaption><span>Eredeti</span><span>Tisztítva</span></figcaption>
      </figure>
      {problem && <p className="error" role="alert">{problem}</p>}
      <fieldset className="sizes">
        <legend>Mennyire</legend>
        {([['soft', 'Finoman'], ['strong', 'Erősen']] as const).map(([id, label]) => <button type="button" key={id} aria-pressed={strength === id} onClick={() => setStrength(id)}>{label}</button>)}
      </fieldset>
      <p className="note">Ahol a kép áll, több kocka átlagából tűnik el a szemcse; ahol mozog, ott kicsit lágyul a kép.</p>
    </RenderDialog>
  );
}
