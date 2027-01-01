import { useEffect, useRef, useState } from 'react';
import type { MusicVolume } from '../audio/music';
import { formatTime } from '../model/format';
import type { SongPart } from '../model/songs';
import type { Music } from '../model/types';
import { Icon } from './icons';

interface Props {
  music: Music | null;
  /** 0–1: a beszéd keresése; null, ha már kész. */
  listening: number | null;
  playing: boolean;
  onPick: (file: File) => Promise<void>;
  onVolume: (volume: MusicVolume) => void;
  onRemove: () => void;
  /** A lejátszófej helye, és ahol másik zenére vált. */
  at: number;
  parts: readonly { at: number; part: SongPart }[];
  /** Innentől ez a zene szól, vagy fájl nélkül semmi. */
  onPart: (file: File | null) => Promise<void>;
  onPartVolume: (id: string, volume: MusicVolume) => void;
  onPartRemove: (id: string) => void;
  /** A videó végén szóló zene a saját végével záruljon. */
  ending: boolean;
  onEnding: (on: boolean) => Promise<void>;
  onToggle: () => void;
  onClose: () => void;
}

const VOLUMES: [MusicVolume, string][] = [['soft', 'Halk'], ['medium', 'Közepes'], ['loud', 'Hangos']];

export function MusicDialog({ music, listening, playing, onPick, onVolume, onRemove, at, parts, onPart, onPartVolume, onPartRemove, ending, onEnding, onToggle, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [matching, setMatching] = useState(false);
  useEffect(() => dialog.current?.showModal(), []);

  const more = useRef<HTMLInputElement>(null);
  const pick = async (file: File | null, use: (file: File) => Promise<void> = onPick) => {
    setBusy(true);
    setError(null);
    try {
      await (file ? use(file) : onPart(null));
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="music-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="music-title">Háttérzene</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <input ref={input} type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg,.flac" hidden data-testid="music-input" onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) void pick(file);
      }} />
      <input ref={more} type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg,.flac" hidden data-testid="more-music-input" onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) void pick(file, onPart);
      }} />
      {error && <p className="error" role="alert">{error}</p>}
      {music && !busy ? (
        <>
          <div className="song">
            <Icon name="music" size={26} />
            <div><strong>{music.name}</strong><span>{formatTime(music.duration, false)}</span></div>
            <button type="button" className="icon-btn" aria-label="Zene törlése" onClick={onRemove}><Icon name="trash" /></button>
          </div>
          <fieldset className="sizes">
            <legend>Hangerő</legend>
            {VOLUMES.map(([id, label]) => (
              <button type="button" key={id} aria-pressed={music.volume === id} onClick={() => onVolume(id)}>{label}</button>
            ))}
          </fieldset>
          <p className="note" aria-live="polite">
            {listening === null ? `Amikor beszélsz, magától lehalkul.${ending ? '' : ' Ha a zene rövidebb a videónál, ismétlődik, és a végén elhalkul.'}`
              : `Megkeresem, mikor beszélsz: ${Math.round(listening * 100)}%. Közben bezárhatod az ablakot.`}
          </p>
          <div className="song-tools">
            <button type="button" className="choice" onClick={() => input.current?.click()}>Másik zene</button>
            <button type="button" className="choice strong" disabled={listening !== null} onClick={onToggle}>
              <Icon name={playing ? 'pause' : 'play'} size={18} />{playing ? 'Szünet' : 'Meghallgatom'}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="note">Olyan zenét válassz, amit szabad használnod. Ingyenes zenetár a YouTube Stúdióban is van.</p>
          <button type="button" className="btn primary big" disabled={busy} onClick={() => input.current?.click()}>
            <Icon name="music" />{busy ? 'Betöltöm a zenét…' : 'Zene kiválasztása'}
          </button>
        </>
      )}
      {!busy && (parts.length > 0 ? parts[parts.length - 1].part.song : music) && (
        <label className="check">
          <input type="checkbox" checked={ending} disabled={matching} onChange={(e) => {
            setMatching(true);
            setError(null);
            onEnding(e.target.checked).catch((problem) => setError((problem as Error).message)).finally(() => setMatching(false));
          }} />
          <span><strong>A videó végén a zene is befejeződjön</strong><span>{matching ? 'Megkeresem az ütemeit…' : 'A szám eleje és vége marad, a közepéből hagy ki vagy ismétel, ütemre. Ha később vágsz, magától igazodik.'}</span></span>
        </label>
      )}
      {!busy && parts.length > 0 && (
        <ul className="song-parts" aria-label="Zeneváltások">
          {parts.map(({ at: from, part }) => (
            <li key={part.id}>
              <div><strong>{formatTime(from, false)} után</strong><span>{part.song ? part.song.name : 'nem szól zene'}</span></div>
              {part.song && (
                <select aria-label={`${part.song.name} hangereje`} value={part.song.volume} onChange={(e) => onPartVolume(part.id, e.target.value as MusicVolume)}>
                  {VOLUMES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
              )}
              <button type="button" className="icon-btn" aria-label={`Váltás törlése: ${formatTime(from, false)}`} onClick={() => onPartRemove(part.id)}><Icon name="trash" size={18} /></button>
            </li>
          ))}
        </ul>
      )}
      {!busy && (music || parts.length > 0) && at > 0.5 && !parts.some((p) => Math.abs(p.at - at) < 0.5) && (
        <div className="song-tools">
          <button type="button" className="choice" onClick={() => more.current?.click()}><Icon name="plus" size={18} />Innentől más zene: {formatTime(at, false)}</button>
          <button type="button" className="choice" onClick={() => void pick(null)}>Innentől ne szóljon</button>
        </div>
      )}
    </dialog>
  );
}
