import { useEffect, useRef, useState } from 'react';
import type { MusicVolume } from '../audio/music';
import { formatTime } from '../model/format';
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
  onToggle: () => void;
  onClose: () => void;
}

const VOLUMES: [MusicVolume, string][] = [['soft', 'Halk'], ['medium', 'Közepes'], ['loud', 'Hangos']];

export function MusicDialog({ music, listening, playing, onPick, onVolume, onRemove, onToggle, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => dialog.current?.showModal(), []);

  const pick = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      await onPick(file);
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
            {listening === null ? 'Amikor beszélsz, magától lehalkul. Ha a zene rövidebb a videónál, ismétlődik, és a végén elhalkul.'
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
    </dialog>
  );
}
