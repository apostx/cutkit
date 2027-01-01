import { useEffect, useRef, useState } from 'react';
import { locate } from '../model/timeline';
import { composeThumbnail, encodeThumbnail, thumbnailFrame, type ThumbnailStyle } from '../picture/thumbnail';
import { coverCanvas, coversAt } from '../picture/covers';
import { lookOf } from '../model/looks';
import { isWhole } from '../model/view';
import { NEUTRAL } from '../picture/correction';
import { PictureRenderer, WHOLE } from '../picture/renderer';
import { drawView } from '../picture/view';
import { MiniPlayer } from './MiniPlayer';
import type { SaveProps } from './SaveDialog';

export function ThumbnailTab({ clips, sources, time, covers, look, canPicture, onReady }: SaveProps & { canPicture: boolean; onReady: (file: File) => void }) {
  const [now, setNow] = useState(time);
  const [playing, setPlaying] = useState(false);
  const [style, setStyle] = useState<ThumbnailStyle>({ text: '', position: 'bottom', vivid: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** A kész terv arról a kockáról, amelyikről készült; léptetéskor a videó látszik helyette. */
  const [shown, setShown] = useState<number | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const cache = useRef<{ key: string; frame: OffscreenCanvas } | null>(null);

  const position = locate(clips, now)!;
  const source = sources.get(clips[position.index].sourceId)!;
  const at = Math.min(position.sourceTime, clips[position.index].out - 0.01);
  const plain = !style.text.trim() && !style.vivid;
  /** Amit a videóban kitakart, az a bélyegképen se látsszon. */
  const covered = async (width?: number) => {
    const frame = await thumbnailFrame(source, at, width);
    coverCanvas(frame.getContext('2d')!, coversAt(covers, now, frame.width, frame.height));
    const { view, fixed } = clips[position.index];
    const style = fixed ? null : lookOf(look);
    if (isWhole(view) && !style) return frame;
    const shown = new OffscreenCanvas(frame.width, frame.height);
    drawView(shown.getContext('2d')!, frame, view, frame.width, frame.height);
    if (style) {
      const renderer = new PictureRenderer(frame.width, frame.height);
      shown.getContext('2d')!.drawImage(renderer.draw(shown, NEUTRAL, WHOLE, style), 0, 0);
      renderer.close();
    }
    return shown;
  };

  useEffect(() => {
    if (plain || playing) {
      setShown(null);
      return;
    }
    let stale = false;
    const timer = setTimeout(async () => {
      const key = `${source.id}@${at.toFixed(3)}`;
      if (cache.current?.key !== key) cache.current = { key, frame: await covered(960) };
      const picture = await composeThumbnail(cache.current.frame, style);
      if (stale || !canvas.current) return;
      canvas.current.width = picture.width;
      canvas.current.height = picture.height;
      canvas.current.getContext('2d')!.drawImage(picture, 0, 0);
      setShown(now);
    }, 200);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [source, at, now, style, plain, playing]);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const blob = await encodeThumbnail(await composeThumbnail(await covered(), style));
      onReady(new File([blob], `${source.name}-belyegkep.jpg`, { type: 'image/jpeg' }));
    } catch (problem) {
      setError((problem as Error).message);
      setBusy(false);
    }
  };

  return (
    <>
      <MiniPlayer clips={clips} sources={sources} time={now} covers={covers} onTime={setNow} onPlaying={setPlaying}>
        <canvas ref={canvas} className="cover" style={{ visibility: shown === now ? 'visible' : 'hidden' }} />
      </MiniPlayer>
      <label className="field">
        <span>Felirat</span>
        <input type="text" value={style.text} maxLength={60} placeholder="Nem kötelező, pár szó" onChange={(e) => setStyle({ ...style, text: e.target.value })} />
      </label>
      {style.text.trim() && (
        <fieldset className="sizes">
          <legend>Felirat helye</legend>
          <button type="button" aria-pressed={style.position === 'top'} onClick={() => setStyle({ ...style, position: 'top' })}>Fent</button>
          <button type="button" aria-pressed={style.position === 'bottom'} onClick={() => setStyle({ ...style, position: 'bottom' })}>Lent</button>
        </fieldset>
      )}
      {canPicture && (
        <label className="check">
          <input type="checkbox" checked={style.vivid} onChange={(e) => setStyle({ ...style, vivid: e.target.checked })} />
          <span><strong>Élénkebb kép</strong><span>Világosabb, kontrasztosabb, színesebb.</span></span>
        </label>
      )}
      <div className="sheet-foot">
        {error && <p className="error" role="alert">{error}</p>}
        <button type="button" className="btn primary big" disabled={busy} onClick={save}>{busy ? 'Készül…' : 'Bélyegkép elkészítése'}</button>
      </div>
    </>
  );
}
