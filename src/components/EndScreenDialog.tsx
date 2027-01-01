import { useEffect, useRef, useState } from 'react';
import { stillVideo } from '../export/still';
import type { EndCard } from '../model/project';
import { TITLE_COLORS } from '../model/titles';
import type { Source } from '../model/types';
import { END_LENGTHS, SHORTEST_VIDEO, paintEndScreen, type EndScreen } from '../picture/endscreen';
import { thumbnailFrame } from '../picture/thumbnail';
import { Icon } from './icons';

interface Props {
  value: (EndCard & { length: number }) | null;
  /** A videó utolsó kockája, a háttérhez. */
  frame: { source: Source; time: number };
  size: { width: number; height: number };
  /** A videó hossza a záróképernyő nélkül. */
  total: number;
  onSave: (media: Source, card: Omit<EndCard, 'sourceId'>, length: number) => void;
  onRemove: () => void;
  onClose: () => void;
}

const COLORS = [['#101820', 'Fekete'], ...TITLE_COLORS] as const;
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Végkép üres helyekkel, ahová a YouTube az ajánlott videókat és a feliratkozás gombot teszi. */
export function EndScreenDialog({ value, frame, size, total, onSave, onRemove, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [layout, setLayout] = useState<EndScreen['layout']>(value?.layout ?? 'two');
  const [text, setText] = useState(value?.text ?? 'Köszönöm, hogy megnézted!');
  // A saját képet nem tesszük el külön, csak a kész végképben van meg.
  const [back, setBack] = useState<string>(value?.back === 'photo' ? 'last' : value?.back ?? 'last');
  const [photo, setPhoto] = useState<ImageBitmap | null>(null);
  const [length, setLength] = useState(value?.length ?? 20);
  const [last, setLast] = useState<OffscreenCanvas | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => {
    let stale = false;
    thumbnailFrame(frame.source, frame.time, 960).then((found) => { if (!stale) setLast(found); }, () => { if (!stale) setLast(new OffscreenCanvas(16, 9)); });
    return () => { stale = true; };
  }, [frame.source, frame.time]);

  const design: EndScreen = { layout, text, back: back === 'photo' && photo ? { kind: 'photo', picture: photo } : back === 'last' || back === 'photo' ? { kind: 'last' } : { kind: 'color', color: back } };
  const [width, height] = [960, even((960 * size.height) / size.width)];
  useEffect(() => {
    if (!last) return;
    let stale = false;
    void paintEndScreen(design, last, width, height).then((picture) => { if (!stale) canvas.current?.getContext('2d')!.drawImage(picture, 0, 0); });
    return () => { stale = true; };
  }, [last, layout, text, back, photo, width, height]);

  const choose = async (file: File | undefined) => {
    if (!file) return;
    try {
      setPhoto(await createImageBitmap(file));
      setBack('photo');
      setError(null);
    } catch {
      setError('Ezt a képet a böngésző nem tudja megnyitni. Próbáld JPG vagy PNG fájllal.');
    }
  };
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const picture = await paintEndScreen(design, last!, even(size.width), even(size.height));
      onSave(await stillVideo(picture, 'Záróképernyő'), { layout, text, back: back as EndCard['back'] }, length);
      dialog.current?.close();
    } catch (problem) {
      setError((problem as Error).message);
      setBusy(false);
    }
  };

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="end-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="end-title">Záróképernyő</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <canvas ref={canvas} className="title-preview" width={width} height={height} role="img" aria-label="A záróképernyő előnézete" style={{ aspectRatio: `${width} / ${height}`, width: `min(100%, ${(30 * width) / height}dvh)` }} />
      <p className="note">A keretek helyére a YouTube Stúdióban teszed rá az ajánlott videót és a feliratkozás gombot, feltöltés után a „Záróképernyő” pontnál.</p>
      <fieldset className="sizes">
        <legend>Mi kerüljön rá</legend>
        <button type="button" aria-pressed={layout === 'two'} onClick={() => setLayout('two')}>Két videó</button>
        <button type="button" aria-pressed={layout === 'one'} onClick={() => setLayout('one')}>Egy nagy videó</button>
      </fieldset>
      <label className="field">
        <span>Szöveg</span>
        <input type="text" value={text} maxLength={60} placeholder="Nem kötelező" onChange={(e) => setText(e.target.value)} />
      </label>
      <fieldset className="sizes">
        <legend>Háttér</legend>
        <button type="button" aria-pressed={back === 'last'} onClick={() => setBack('last')}>Az utolsó kocka</button>
        <button type="button" aria-pressed={back === 'photo'} onClick={() => picker.current?.click()}>Saját kép</button>
        <button type="button" aria-pressed={back.startsWith('#')} onClick={() => setBack(back.startsWith('#') ? back : '#101820')}>Egy szín</button>
      </fieldset>
      <input ref={picker} type="file" accept="image/*" hidden data-testid="end-input" onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ''; }} />
      {back.startsWith('#') && (
        <fieldset className="swatches">
          <legend>Szín</legend>
          {COLORS.map(([hex, name]) => <button type="button" key={hex} aria-label={name} aria-pressed={back === hex} style={{ background: hex }} onClick={() => setBack(hex)} />)}
        </fieldset>
      )}
      <fieldset className="sizes">
        <legend>Meddig látszik</legend>
        {END_LENGTHS.map((s) => <button type="button" key={s} aria-pressed={s === length} onClick={() => setLength(s)}>{s} mp</button>)}
      </fieldset>
      {total + length < SHORTEST_VIDEO && <p className="note">A YouTube csak a legalább {SHORTEST_VIDEO} másodperces videóhoz ad záróképernyőt, a tiéd ezzel együtt {Math.round(total + length)} másodperc lenne.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="title-actions">
        {value && <button type="button" className="btn big" disabled={busy} onClick={() => { onRemove(); dialog.current?.close(); }}><Icon name="trash" />Törlés</button>}
        <button type="button" className="btn primary big" disabled={busy || !last} onClick={save}><Icon name="check" />{busy ? 'Készül…' : value ? 'Kicserélem' : 'A videó végére teszem'}</button>
      </div>
    </dialog>
  );
}
