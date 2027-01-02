import { useEffect, useRef, useState } from 'react';
import { soundVideo } from '../export/soundVideo';
import { TITLE_COLORS } from '../model/titles';
import type { Source } from '../model/types';
import type { SoundWave } from '../model/wave';
import { paintCard, paintPhoto } from '../picture/photo';
import { drawWave } from '../picture/wave';
import { Icon } from './icons';
import { CARD_COLORS } from './CardDialog';
import { Trouble } from './Trouble';

interface Props {
  file: File;
  onDone: (media: Source, wave: SoundWave | null) => Promise<void>;
  onClose: () => void;
}

const SHAPES = [['Fekvő', 1920, 1080], ['Álló', 1080, 1920], ['Négyzet', 1080, 1080]] as const;
/** Minta az előnézethez: olyan, mintha épp beszélne valaki. */
const SAMPLE = Uint8Array.from({ length: 60 }, (_, i) => 90 + 80 * Math.sin(i * 0.9) + 70 * Math.sin(i * 0.37));

/** Podcastból vagy más hangfelvételből videó: egy kép, előtte a hangra mozgó hullám. */
export function SoundVideoDialog({ file, onDone, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [shape, setShape] = useState(0);
  const [color, setColor] = useState<string>(CARD_COLORS[1][0]);
  const [photo, setPhoto] = useState<ImageBitmap | null>(null);
  const [wave, setWave] = useState<SoundWave | null>({ color: '#ffd23f', place: 'middle' });
  const [ratio, setRatio] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const work = useRef<AbortController | null>(null);
  useEffect(() => {
    dialog.current?.showModal();
    return () => work.current?.abort();
  }, []);
  const [, width, height] = SHAPES[shape];
  const paint = (w: number, h: number) => (photo ? paintPhoto(photo, w, h) : paintCard(color, w, h));
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    context.drawImage(paint(width / 2, height / 2), 0, 0);
    if (wave) drawWave(context, wave, SAMPLE, 1.4, width / 2, height / 2);
  }, [shape, color, photo, wave]);

  const choose = (picked: File | undefined) => {
    if (picked) createImageBitmap(picked).then((found) => { setPhoto(found); setError(null); }, () => setError('Ezt a képet a böngésző nem tudja megnyitni. Próbáld JPG vagy PNG fájllal.'));
  };
  const make = async () => {
    const abort = new AbortController();
    work.current = abort;
    setError(null);
    setRatio(0);
    try {
      await onDone(await soundVideo(file, paint(width, height), { signal: abort.signal, onProgress: (r) => { if (!abort.signal.aborted) setRatio(r); } }), wave);
    } catch (problem) {
      if (abort.signal.aborted) return;
      setError((problem as Error).message);
      setRatio(null);
    }
  };

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="soundvideo-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="soundvideo-title">Videó hangból</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <canvas ref={canvas} className="title-preview" width={width / 2} height={height / 2} role="img" aria-label="A videó előnézete" style={{ aspectRatio: `${width} / ${height}`, width: `min(100%, ${(30 * width) / height}dvh)` }} />
      <p className="note">Ebből lesz videó: <strong>{file.name}</strong>. Utána ugyanúgy vághatod, és tehetsz rá címet vagy képeket, mint bármelyik videóra.</p>
      <fieldset className="sizes">
        <legend>A videó alakja</legend>
        {SHAPES.map(([name], i) => <button type="button" key={name} aria-pressed={shape === i} onClick={() => setShape(i)}>{name}</button>)}
      </fieldset>
      <fieldset className="swatches">
        <legend>Háttér</legend>
        {CARD_COLORS.map(([hex, name]) => <button type="button" key={hex} aria-label={name} aria-pressed={!photo && color === hex} style={{ background: hex }} onClick={() => { setPhoto(null); setColor(hex); }} />)}
        <button type="button" className="choice" aria-pressed={!!photo} onClick={() => picker.current?.click()}><Icon name="insert" size={20} />Saját kép</button>
      </fieldset>
      <input ref={picker} type="file" accept="image/*" hidden data-testid="soundvideo-picture" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} />
      <fieldset className="swatches">
        <legend>Mozgó hanghullám</legend>
        {TITLE_COLORS.map(([hex, name]) => <button type="button" key={hex} aria-label={`${name} hullám`} aria-pressed={wave?.color === hex} style={{ background: hex }} onClick={() => setWave({ place: wave?.place ?? 'middle', color: hex })} />)}
        <button type="button" className="choice" aria-pressed={!wave} onClick={() => setWave(null)}>Nem kell</button>
      </fieldset>
      {error && <Trouble text={error} />}
      {ratio !== null && <progress max={1} value={ratio} aria-label="Készül a videó" />}
      <button type="button" className="btn primary big" disabled={ratio !== null} onClick={make}><Icon name="check" />{ratio !== null ? `Készül: ${Math.floor(ratio * 100)}%` : 'Videó készítése'}</button>
    </dialog>
  );
}
