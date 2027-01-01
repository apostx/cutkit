import { useEffect, useRef, useState } from 'react';
import type { MatteJob } from '../export/run';
import { matteFrame, matteRange } from '../matte/client';
import { matteSize } from '../matte/size';
import { formatTime } from '../model/format';
import { TITLE_COLORS } from '../model/titles';
import type { Clip, Source } from '../model/types';
import { paintBack } from '../picture/key';
import { MattePainter, type MatteBack } from '../picture/matte';
import { thumbnailFrame } from '../picture/thumbnail';
import { RenderDialog } from './RenderDialog';

interface Props {
  /** Háttércsere, vagy fény a beszélőre: ugyanaz a maszk kell mindkettőhöz. */
  mode: 'back' | 'light';
  clip: Clip;
  source: Source;
  time: number;
  /** Elkészíti a darabot az új háttérrel vagy fénnyel. */
  onRender: (matte: MatteJob, signal: AbortSignal, onProgress: (ratio: number) => void) => Promise<void>;
  onClose: () => void;
}

const COLORS = [...TITLE_COLORS, ['#101820', 'Fekete']] as const;
const STRENGTHS = [[1, 'Kicsit'], [2, 'Közepesen'], [3, 'Nagyon']] as const;
/** A maszkok keresése a munka nagyobbik fele. */
const SHARE = 0.5;
/** Ennél hosszabb darabnál szólunk, hogy sokáig tart, másodperc. */
const LONG = 60;

/** A beszélő mögötti háttér elmosása vagy cseréje, zöld vászon nélkül. */
export function MatteDialog({ mode, clip, source, time, onRender, onClose }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [picture, setPicture] = useState<OffscreenCanvas | null>(null);
  const [mask, setMask] = useState<Awaited<ReturnType<typeof matteFrame>> | null>(null);
  const [kind, setKind] = useState<'blur' | 'color' | 'image' | 'light'>(mode === 'light' ? 'light' : 'blur');
  const [strength, setStrength] = useState<1 | 2 | 3>(2);
  const [color, setColor] = useState<string>('#2fc7a1');
  const [image, setImage] = useState<ImageBitmap | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    (async () => {
      const frame = await thumbnailFrame(source, time, 960);
      if (stale) return;
      setPicture(frame);
      const found = await matteFrame(frame);
      if (!stale) setMask(found);
    })().catch((error) => { if (!stale) setProblem((error as Error).message); });
    return () => { stale = true; };
  }, [source, time]);

  const backFor = (width: number, height: number): MatteBack => (kind === 'blur' || kind === 'light' ? { kind, strength }
    : { kind: 'image', image: paintBack(kind === 'image' && image ? image : color, width, height).transferToImageBitmap() });
  useEffect(() => {
    const el = canvas.current;
    if (!picture || !el) return;
    const { width, height } = picture;
    Object.assign(el, { width, height });
    const context = el.getContext('2d')!;
    if (!mask) {
      context.drawImage(picture, 0, 0);
      return;
    }
    try {
      const painter = new MattePainter(width, height, backFor(width, height));
      context.drawImage(painter.draw(picture, mask.alpha, mask.width, mask.height), 0, 0);
      painter.close();
    } catch (error) {
      setProblem((error as Error).message);
    }
  }, [picture, mask, kind, strength, color, image]);

  const choose = async (file: File | undefined) => {
    if (!file) return;
    try {
      setImage(await createImageBitmap(file));
      setKind('image');
      setProblem(null);
    } catch {
      setProblem('Ezt a képet a böngésző nem tudja megnyitni. Próbáld JPG vagy PNG fájllal.');
    }
  };
  /** A kép negyedénél kevesebb ember már gyanús: lehet, hogy senki sincs a képen. */
  const person = mask ? mask.alpha.reduce((sum, a) => sum + Number(a > 128), 0) / mask.alpha.length : null;

  return (
    <RenderDialog title={mode === 'light' ? 'Fény a beszélőre' : 'Háttér elmosása'} action="Elkészítem" disabled={!mask} onClose={onClose}
      note={mask ? `A kijelölt ${formatTime(clip.out - clip.in)} hosszú darabról új másolat készül. A gépeden fut, a videód nem megy sehová.` : 'Megkeresem az embert a képen. Első alkalommal kb. 10 MB-ot letölt…'}
      run={async (signal, onProgress) => {
        const mattes = await matteRange(source.file, clip.in, clip.out, signal, (ratio) => onProgress(ratio * SHARE));
        if (mattes.length === 0) throw new Error('Ebből a darabból egy kockát sem tudtam kiolvasni.');
        await onRender({ mattes, ...matteSize(source.width, source.height), back: backFor(Math.round(source.width), Math.round(source.height)) }, signal, (ratio) => onProgress(SHARE + ratio * (1 - SHARE)));
      }}>
      <canvas ref={canvas} className="view-canvas" role="img" aria-label="Így fog kinézni" style={{ aspectRatio: `${source.width} / ${source.height}` }} />
      {clip.out - clip.in > LONG && <p className="note">Ez hosszú darab: az elkészítése akár négyszer ennyi ideig is eltarthat. Ha csak egy része kell, előbb vágd ketté.</p>}
      {problem && <p className="error" role="alert">{problem}</p>}
      {person !== null && person < 0.04 && <p className="error" role="alert">Ezen a képkockán alig látok embert. Állj olyan pillanatra, ahol jól látszik, és nézd meg, jó-e.</p>}
      {mode === 'back' && <fieldset className="sizes">
        <legend>Mi legyen mögötted</legend>
        <button type="button" aria-pressed={kind === 'blur'} onClick={() => setKind('blur')}>Elmosva</button>
        <button type="button" aria-pressed={kind === 'image'} onClick={() => picker.current?.click()}>Egy kép</button>
        <button type="button" aria-pressed={kind === 'color'} onClick={() => setKind('color')}>Egy szín</button>
      </fieldset>}
      <input ref={picker} type="file" accept="image/*" hidden data-testid="matte-input" onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ''; }} />
      {(kind === 'blur' || kind === 'light') && (
        <fieldset className="sizes">
          <legend>Mennyire</legend>
          {STRENGTHS.map(([id, label]) => <button type="button" key={id} aria-pressed={strength === id} onClick={() => setStrength(id)}>{label}</button>)}
        </fieldset>
      )}
      {kind === 'color' && (
        <fieldset className="swatches">
          <legend>Szín</legend>
          {COLORS.map(([hex, name]) => <button type="button" key={hex} aria-label={name} aria-pressed={color === hex} style={{ background: hex }} onClick={() => setColor(hex)} />)}
        </fieldset>
      )}
      <p className="note">A kamerának beszélő, közeli embernél működik jól. Távoli vagy több embernél, zsúfolt képen téved{mode === 'back' ? '; ott az „Elmosva” a legkevésbé feltűnő' : ''}.</p>
    </RenderDialog>
  );
}
