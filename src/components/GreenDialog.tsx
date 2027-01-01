import { useEffect, useRef, useState } from 'react';
import { TITLE_COLORS } from '../model/titles';
import type { Source } from '../model/types';
import { KeyPainter, findKeyColor, paintBack, type KeySettings } from '../picture/key';
import { thumbnailFrame } from '../picture/thumbnail';
import { Icon } from './icons';
import { RenderDialog } from './RenderDialog';

interface Props {
  source: Source;
  time: number;
  /** Elkészíti a darabot az új háttérrel. */
  onRender: (key: KeySettings & { back: ImageBitmap }, signal: AbortSignal, onProgress: (ratio: number) => void) => Promise<void>;
  onClose: () => void;
}

/** Zöld vagy kék háttér cseréje színre vagy képre; a minta a lejátszó mostani kockáján mutatja az eredményt. */
export function GreenDialog({ source, time, onRender, onClose }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [picture, setPicture] = useState<OffscreenCanvas | null>(null);
  const [color, setColor] = useState<KeySettings['color'] | null>(null);
  const [strength, setStrength] = useState(0.5);
  const [back, setBack] = useState<string | ImageBitmap>('#ffffff');
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    thumbnailFrame(source, time, 960).then((frame) => {
      if (stale) return;
      setPicture(frame);
      setColor(findKeyColor(frame.getContext('2d')!.getImageData(0, 0, frame.width, frame.height).data, frame.width, frame.height));
    }, () => setProblem('Ezt a képkockát nem sikerült megnyitni.'));
    return () => { stale = true; };
  }, [source, time]);

  const painter = useRef<KeyPainter | null>(null);
  useEffect(() => () => painter.current?.close(), []);
  useEffect(() => {
    const el = canvas.current;
    if (!picture || !el) return;
    const { width, height } = picture;
    Object.assign(el, { width, height });
    const context = el.getContext('2d')!;
    if (!color) {
      context.drawImage(picture, 0, 0);
      return;
    }
    try {
      painter.current ??= new KeyPainter(width, height);
      painter.current.back = paintBack(back, width, height);
      context.drawImage(painter.current.draw(picture, { color, strength }), 0, 0);
    } catch (error) {
      setProblem((error as Error).message);
    }
  }, [picture, color, strength, back]);

  const choose = async (file: File | undefined) => {
    if (!file) return;
    try {
      setBack(await createImageBitmap(file));
      setProblem(null);
    } catch {
      setProblem('Ezt a képet a böngésző nem tudja megnyitni. Próbáld JPG vagy PNG fájllal.');
    }
  };

  return (
    <RenderDialog title="Zöld háttér cseréje" action="Kicserélem a hátteret" disabled={!color} onClose={onClose}
      note={color ? 'Ha más színt kell kivenni, koppints a képen a háttérre.' : picture ? 'Nem látok egyszínű zöld vagy kék hátteret. Koppints a képen a háttérre.' : 'Megnézem a hátteret…'}
      run={async (signal, onProgress) => {
        const size = [Math.round(source.width), Math.round(source.height)] as const;
        await onRender({ color: color!, strength, back: paintBack(back, ...size).transferToImageBitmap() }, signal, onProgress);
      }}>
      <canvas ref={canvas} className="view-canvas draw" aria-label="Így fog kinézni" style={{ aspectRatio: `${source.width} / ${source.height}` }}
        onClick={(e) => {
          if (!picture) return;
          const box = e.currentTarget.getBoundingClientRect();
          const x = Math.min(picture.width - 5, Math.max(0, Math.round(((e.clientX - box.left) / box.width) * picture.width) - 2));
          const y = Math.min(picture.height - 5, Math.max(0, Math.round(((e.clientY - box.top) / box.height) * picture.height) - 2));
          const { data } = picture.getContext('2d')!.getImageData(x, y, 5, 5);
          const mean = (k: number) => data.reduce((sum, v, i) => (i % 4 === k ? sum + v : sum), 0) / 25 / 255;
          const picked: KeySettings['color'] = [mean(0), mean(1), mean(2)];
          if (Math.max(...picked) - Math.min(...picked) < 0.12) setProblem('Ez a pont nem elég színes. Szürke, fehér vagy fekete háttér nem cserélhető.');
          else {
            setProblem(null);
            setColor(picked);
          }
        }} />
      {problem && <p className="error" role="alert">{problem}</p>}
      <fieldset className="swatches">
        <legend>Új háttér</legend>
        {[...TITLE_COLORS, ['#101820', 'Fekete']].map(([hex, name]) => <button type="button" key={hex} aria-label={name} aria-pressed={back === hex} style={{ background: hex }} onClick={() => setBack(hex)} />)}
      </fieldset>
      <button type="button" className="choice" aria-pressed={typeof back !== 'string'} onClick={() => picker.current?.click()}><Icon name="insert" size={18} />{typeof back === 'string' ? 'Inkább egy kép legyen' : 'Másik kép választása'}</button>
      <input ref={picker} type="file" accept="image/*" hidden data-testid="back-input" onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ''; }} />
      <label className="slide">
        <span>Mennyit vegyen ki</span>
        <input type="range" min={0} max={1} step={0.02} value={strength} onChange={(e) => setStrength(Number(e.target.value))} />
      </label>
    </RenderDialog>
  );
}
