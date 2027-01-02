import { useEffect, useRef, useState } from 'react';
import { stillVideo } from '../export/still';
import { stillClip } from '../model/timeline';
import type { Clip, Music, Source } from '../model/types';
import { paintPhoto } from '../picture/photo';
import { Icon } from './icons';
import { Trouble } from './Trouble';

export interface PhotoFilm {
  media: Source[];
  clips: Clip[];
  /** Új zene a képek alá. */
  song: File | null;
  /** A képek a zene ütemére váltsanak. */
  onBeat: boolean;
}

interface Props {
  first: readonly File[];
  /** A mostani videó mérete; null, ha most kezdődik. */
  size: { width: number; height: number } | null;
  music: Music | null;
  onDone: (film: PhotoFilm) => Promise<void>;
  onClose: () => void;
}

interface Photo {
  id: number;
  file: File;
  url: string;
}

const SHAPES = [['Fekvő', 1920, 1080], ['Álló', 1080, 1920], ['Négyzet', 1080, 1080]] as const;
const LENGTHS = [2, 3, 5, 8];
/** Ennyit mozdul egy kép, amíg látszik. */
const ZOOM = 1.12;
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
/** A fényképezők sorszámozott nevet adnak, így a név szerinti sorrend egyben a készítés sorrendje. */
const byName = (a: File, b: File) => a.name.localeCompare(b.name, 'hu', { numeric: true });

/** Fotókból egymás utáni képek, lassú mozgással: telefonos képekből néhány koppintással videó. */
export function PhotosDialog({ first, size, music, onDone, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const songPicker = useRef<HTMLInputElement>(null);
  const count = useRef(0);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [broken, setBroken] = useState<string[]>([]);
  /** Ennyi kép még nyílik: addig a videó hiányos lenne. */
  const [opening, setOpening] = useState(0);
  const [shape, setShape] = useState(0);
  const [length, setLength] = useState(3);
  const [moving, setMoving] = useState(true);
  const [dissolve, setDissolve] = useState(true);
  const [song, setSong] = useState<File | null>(null);
  const [onBeat, setOnBeat] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const urls = useRef<string[]>([]);
  const stopped = useRef(false);

  const add = async (files: readonly File[]) => {
    setOpening((n) => n + files.length);
    for (const file of [...files].sort(byName)) {
      const url = URL.createObjectURL(file);
      urls.current.push(url);
      const image = new Image();
      image.src = url;
      try {
        await image.decode();
        setPhotos((old) => [...old, { id: count.current++, file, url }]);
      } catch {
        setBroken((old) => [...old, file.name]);
      }
      setOpening((n) => n - 1);
    }
  };
  useEffect(() => {
    dialog.current?.showModal();
    stopped.current = false;
    void add(first);
    return () => {
      stopped.current = true;
      urls.current.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  const swap = (i: number, j: number) => setPhotos((old) => old.map((p, k) => (k === i ? old[j] : k === j ? old[i] : p)));
  const tune = song ?? music;
  const make = async () => {
    setError(null);
    setDone(0);
    const { width, height } = size ?? { width: SHAPES[shape][1], height: SHAPES[shape][2] };
    try {
      const media: Source[] = [];
      for (const [i, { file }] of photos.entries()) {
        const bitmap = await createImageBitmap(file);
        const picture = paintPhoto(bitmap, even(width), even(height));
        bitmap.close();
        media.push(await stillVideo(picture, file.name.replace(/\.[^.]+$/, '')));
        if (stopped.current) return;
        setDone(i + 1);
      }
      // Közelítés és távolodás felváltva: így a váltásnál egyforma a nagyítás, és az átúszás nem ugrik.
      const clips = media.map(({ id }, i): Clip => ({
        ...stillClip(id, length),
        ...(moving && { drift: { kind: i % 2 ? 'out' : 'in', zoom: ZOOM, x: 0.5, y: 0.46 } }),
        ...(dissolve && i > 0 && { dissolve: { kind: 'cross', length: Math.min(0.8, length / 3) } }),
      }));
      await onDone({ media, clips, song, onBeat: onBeat && !!tune });
    } catch (problem) {
      setError((problem as Error).message);
      setDone(null);
    }
  };

  return (
    <dialog ref={dialog} className="sheet wide" aria-labelledby="photos-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="photos-title">{size ? 'Fotók egymás után' : 'Videó fotókból'}</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      {photos.length === 0 && <p className="note">Válaszd ki a képeket; ebben a sorrendben jönnek majd egymás után, és közben lassan mozognak.</p>}
      {photos.length > 0 && (
        <ol className="photos" aria-label="Fotók">
          {photos.map(({ id, file, url }, i) => (
            <li key={id}>
              <img src={url} alt={file.name} />
              <div>
                <button type="button" className="icon-btn" aria-label={`${i + 1}. kép előrébb`} disabled={i === 0} onClick={() => swap(i, i - 1)}><Icon name="left" size={18} /></button>
                <button type="button" className="icon-btn" aria-label={`${i + 1}. kép törlése`} onClick={() => setPhotos((old) => old.filter((p) => p.id !== id))}><Icon name="trash" size={18} /></button>
                <button type="button" className="icon-btn" aria-label={`${i + 1}. kép hátrébb`} disabled={i === photos.length - 1} onClick={() => swap(i, i + 1)}><Icon name="right" size={18} /></button>
              </div>
            </li>
          ))}
        </ol>
      )}
      {broken.length > 0 && <p className="error" role="alert">Ezt nem tudom megnyitni: {broken.join(', ')}. JPG, PNG vagy WebP biztosan jó.</p>}
      <input ref={picker} type="file" accept="image/*" multiple hidden data-testid="photos-input" onChange={(e) => { void add([...e.target.files ?? []]); e.target.value = ''; }} />
      <button type="button" className={photos.length ? 'choice' : 'btn big'} onClick={() => picker.current?.click()}><Icon name="plus" />{photos.length ? 'Még fotó' : 'Fotók kiválasztása'}</button>
      {!size && (
        <fieldset className="sizes">
          <legend>A videó alakja</legend>
          {SHAPES.map(([name], i) => <button type="button" key={name} aria-pressed={shape === i} onClick={() => setShape(i)}>{name}</button>)}
        </fieldset>
      )}
      <fieldset className="sizes">
        <legend>Meddig látszik egy kép</legend>
        {LENGTHS.map((s) => <button type="button" key={s} aria-pressed={length === s} onClick={() => setLength(s)}>{s} mp</button>)}
      </fieldset>
      <label className="check"><input type="checkbox" checked={moving} onChange={(e) => setMoving(e.target.checked)} /><span><strong>Lassú mozgás</strong><span>A képek felváltva közelítenek és távolodnak.</span></span></label>
      <label className="check"><input type="checkbox" checked={dissolve} onChange={(e) => setDissolve(e.target.checked)} /><span><strong>Átúszás a képek között</strong></span></label>
      <input ref={songPicker} type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg,.flac" hidden data-testid="photos-song" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) { setSong(file); setOnBeat(true); } }} />
      <button type="button" className="choice" onClick={() => songPicker.current?.click()}><Icon name="music" size={20} />{song ? `Zene: ${song.name}` : music ? `Másik zene ehelyett: ${music.name}` : 'Zene a képek alá (nem kötelező)'}</button>
      {tune && <label className="check"><input type="checkbox" checked={onBeat} onChange={(e) => setOnBeat(e.target.checked)} /><span><strong>A zene ütemére váltson</strong><span>A képek ideje kicsit változik, hogy a váltás ütemre essen.</span></span></label>}
      {error && <Trouble text={error} />}
      {done !== null && <progress max={photos.length} value={done} aria-label="Elkészült képek" />}
      <button type="button" className="btn primary big" disabled={photos.length === 0 || opening > 0 || done !== null} onClick={make}><Icon name="check" />{opening > 0 ? `Megnyitom a képeket, még ${opening}…` : done !== null ? `Készül: ${done}/${photos.length}` : size ? 'A videó végére teszem' : `Videó készítése${photos.length ? `, kb. ${photos.length * length} mp` : ''}`}</button>
    </dialog>
  );
}
