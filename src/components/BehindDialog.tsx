import { useEffect, useRef, useState } from 'react';
import type { BehindJob } from '../export/run';
import { matteFrame, matteRange } from '../matte/client';
import { matteSize } from '../matte/size';
import { formatTime } from '../model/format';
import { TITLE_COLORS } from '../model/titles';
import type { Source } from '../model/types';
import { paintBehind, type BehindText } from '../picture/behind';
import { MattePainter } from '../picture/matte';
import { thumbnailFrame } from '../picture/thumbnail';
import { loadTitleFonts } from '../picture/titles';
import { RenderDialog } from './RenderDialog';

interface Props {
  source: Source;
  /** A felvételnek ettől a pontjától, és legfeljebb meddig tarthat. */
  from: number;
  until: number;
  onRender: (behind: BehindJob, length: number, signal: AbortSignal, onProgress: (ratio: number) => void) => Promise<void>;
  onClose: () => void;
}

const LENGTHS = [3, 5, 8] as const;
/** A maszkok keresése a munka nagyobbik fele. */
const SHARE = 0.6;
const look = (text: string) => ({ style: 'big' as const, text, sub: '', color: '#ffffff' });

/** Nagy szöveg a beszélő mögött: a feje és a válla takarja, mintha a szobában volna. */
export function BehindDialog({ source, from, until, onRender, onClose }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [picture, setPicture] = useState<OffscreenCanvas | null>(null);
  const [mask, setMask] = useState<Awaited<ReturnType<typeof matteFrame>> | null>(null);
  const [draft, setDraft] = useState<BehindText>({ text: '', color: '#ffffff', y: 0.36, size: 0.92 });
  const [wanted, setWanted] = useState<number>(5);
  const [ready, setReady] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const length = Math.min(wanted, until - from);
  const shown = { ...draft, text: draft.text.trim() || 'SZIASZTOK' };

  useEffect(() => {
    let stale = false;
    (async () => {
      // Kicsit beljebb nézzük, mert a darab első kockája gyakran még mozdulat közben van.
      const frame = await thumbnailFrame(source, Math.min(from + 0.5, until - 0.02), 960);
      if (stale) return;
      setPicture(frame);
      const found = await matteFrame(frame);
      if (!stale) setMask(found);
    })().catch((error) => { if (!stale) setProblem((error as Error).message); });
    return () => { stale = true; };
  }, [source, from, until]);
  useEffect(() => void loadTitleFonts([look(shown.text)]).then(() => setReady(true)), [shown.text]);
  useEffect(() => {
    const el = canvas.current;
    if (!picture || !el || !ready) return;
    const { width, height } = picture;
    Object.assign(el, { width, height });
    const context = el.getContext('2d')!;
    context.drawImage(picture, 0, 0);
    if (!mask) return;
    try {
      const behind = new OffscreenCanvas(width, height);
      const paper = behind.getContext('2d')!;
      paper.drawImage(picture, 0, 0);
      paper.globalAlpha = draft.text.trim() ? 1 : 0.55;
      paper.drawImage(paintBehind(shown, width, height), 0, 0);
      const painter = new MattePainter(width, height, { kind: 'live' });
      context.drawImage(painter.draw(picture, mask.alpha, mask.width, mask.height, behind), 0, 0);
      painter.close();
    } catch (error) {
      setProblem((error as Error).message);
    }
  }, [picture, mask, ready, shown.text, draft]);

  return (
    <RenderDialog title="Szöveg az ember mögött" action="Elkészítem" disabled={!mask || !draft.text.trim() || length < 0.5} onClose={onClose}
      note={mask ? `A lejátszófejtől ${formatTime(length)} hosszan lesz látható. Erről a részről új másolat készül.` : 'Megkeresem az embert a képen. Első alkalommal kb. 10 MB-ot letölt…'}
      run={async (signal, onProgress) => {
        const mattes = await matteRange(source.file, from, from + length, signal, (ratio) => onProgress(ratio * SHARE));
        if (mattes.length === 0) throw new Error('Ebből a részből egy kockát sem tudtam kiolvasni.');
        const image = paintBehind(draft, source.width, source.height).transferToImageBitmap();
        await onRender({ mattes, ...matteSize(source.width, source.height), image, length }, length, signal, (ratio) => onProgress(SHARE + ratio * (1 - SHARE)));
      }}>
      <canvas ref={canvas} className="view-canvas" role="img" aria-label="Így fog kinézni" style={{ aspectRatio: `${source.width} / ${source.height}` }} />
      {problem && <p className="error" role="alert">{problem}</p>}
      <label className="field">
        <span>Szöveg</span>
        <input type="text" value={draft.text} maxLength={40} placeholder="Egy-két szó" onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
      </label>
      <label className="slide"><span>Magasság</span>
        <input type="range" min={0.1} max={0.9} step={0.01} value={draft.y} aria-label="Magasság" onChange={(e) => setDraft({ ...draft, y: Number(e.target.value) })} /></label>
      <label className="slide"><span>Méret</span>
        <input type="range" min={0.4} max={1} step={0.01} value={draft.size} aria-label="Méret" onChange={(e) => setDraft({ ...draft, size: Number(e.target.value) })} /></label>
      <div className="title-row">
        <fieldset className="sizes">
          <legend>Meddig látszik</legend>
          {LENGTHS.map((seconds) => <button type="button" key={seconds} aria-pressed={wanted === seconds} onClick={() => setWanted(seconds)}>{seconds} mp</button>)}
        </fieldset>
        <fieldset className="swatches">
          <legend>Szín</legend>
          {TITLE_COLORS.map(([color, name]) => <button type="button" key={color} aria-label={name} aria-pressed={draft.color === color} style={{ background: color }} onClick={() => setDraft({ ...draft, color })} />)}
        </fieldset>
      </div>
      <p className="note">Olyan részen jó, ahol közel állsz a kamerához, és van mögötted szabad hely.</p>
    </RenderDialog>
  );
}
