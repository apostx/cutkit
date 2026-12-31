import { useEffect, useRef, useState } from 'react';
import { placeSound } from '../audio/pcm';
import type { Segment, Source } from '../model/types';
import { previewPicture, type PicturePreview } from '../picture/preview';

interface Props {
  segments: Segment[];
  sources: Map<string, Source>;
  time: number;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export function PictureOptions({ segments, sources, time, checked, onChange }: Props) {
  const [preview, setPreview] = useState<PicturePreview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!checked) return;
    const abort = new AbortController();
    setPreview(null);
    setError(null);
    previewPicture(placeSound(segments), time, sources, abort.signal)
      .then(setPreview)
      .catch((problem) => { if (!abort.signal.aborted) setError((problem as Error).message); });
    return () => abort.abort();
  }, [checked, segments, sources, time]);

  return (
    <fieldset className="sound">
      <legend>Képjavítás</legend>
      <label className="check">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span><strong>Automatikus képjavítás</strong><span>Fényerő, kontraszt és színek. Hosszú 4K-nál sokáig tarthat.</span></span>
      </label>
      {checked && (error ? <p className="error" role="alert">{error}</p> : preview ? <Compare preview={preview} /> : (
        <div className="compare compare-wait">Elemzem a képet…</div>
      ))}
      {checked && preview && preview.impact < 0.03 && <p className="note">Ez a kép már most is rendben van, alig változik.</p>}
    </fieldset>
  );
}

/** Előtte-utána csúszka ugyanarról a kockáról. */
function Compare({ preview }: { preview: PicturePreview }) {
  const before = useRef<HTMLCanvasElement>(null);
  const after = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [split, setSplit] = useState(50);
  const { width, height } = preview.before;

  useEffect(() => {
    before.current!.getContext('2d')!.drawImage(preview.before, 0, 0);
    after.current!.getContext('2d')!.drawImage(preview.after, 0, 0);
    box.current!.scrollIntoView({ block: 'center' });
  }, [preview]);

  return (
    <div className="compare" ref={box}>
      <canvas ref={after} width={width} height={height} />
      <canvas ref={before} className="before" width={width} height={height} style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }} />
      <span className="tag left">Eredeti</span>
      <span className="tag right">Javított</span>
      <span className="line" style={{ left: `${split}%` }} />
      <input type="range" min={0} max={100} value={split} aria-label="Eredeti és javított kép összehasonlítása" onChange={(e) => setSplit(Number(e.target.value))} />
    </div>
  );
}
