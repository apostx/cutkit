import { useEffect, useRef, useState } from 'react';
import { EFFECTS, toWav } from '../audio/effects';
import { formatTime } from '../model/format';
import type { SoundItem } from '../model/sounds';
import type { Source } from '../model/types';
import { Icon } from './icons';

interface Props {
  /** Meglévő hang módosítása, vagy null, ha új effekt. */
  value: SoundItem | null;
  at: number;
  onRead: (file: File) => Promise<Source>;
  onAdd: (media: Source, gain: number) => void;
  onGain: (gain: number) => void;
  onRemove: () => void;
  onClose: () => void;
}

const GAINS = [[0.35, 'Halk'], [0.7, 'Közepes'], [1.3, 'Hangos']] as const;

export function SoundDialog({ value, at, onRead, onAdd, onGain, onRemove, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const playing = useRef<HTMLAudioElement | null>(null);
  const [media, setMedia] = useState<Source | null>(null);
  const [gain, setGain] = useState(value?.gain ?? 0.7);
  /** A narráció a felvételkor mért, a sípszó a beállított hangerejéhez képest állítható. */
  const unit = value && value.kind !== 'effect' ? value.gain / 0.7 : 1;
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    dialog.current?.showModal();
    return () => playing.current?.pause();
  }, []);

  const pick = async (file: File) => {
    setError(null);
    try {
      const source = await onRead(file);
      if (!source.sound) throw new Error('Hangfájlt válassz, például MP3-at vagy WAV-ot.');
      if (source.duration > 60) throw new Error('Effektnek legfeljebb 1 perces hang jó. Hosszabb hangot háttérzeneként tehetsz be.');
      setMedia(source);
      playing.current?.pause();
      playing.current = new Audio(source.url);
      playing.current.volume = Math.min(1, gain);
      playing.current.play().catch(() => {});
    } catch (problem) {
      setError((problem as Error).message);
    }
  };

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="sound-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="sound-title">{value ? value.name : 'Hangeffekt'}</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <input ref={input} type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg,.flac" hidden data-testid="sound-input" onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) void pick(file);
      }} />
      {error && <p className="error" role="alert">{error}</p>}
      {!value && (
        <fieldset className="sizes corners">
          <legend>Koppints, és meghallgathatod</legend>
          {EFFECTS.map(({ id, name, render }) => (
            <button type="button" key={id} aria-pressed={media?.name === name} onClick={() => void pick(toWav(render(), name))}>{name}</button>
          ))}
          <button type="button" aria-pressed={!!media && !EFFECTS.some((e) => e.name === media.name)} onClick={() => input.current?.click()}>Saját fájl…</button>
        </fieldset>
      )}
      <fieldset className="sizes">
        <legend>Hangerő</legend>
        {GAINS.map(([level, label]) => (
          <button type="button" key={label} aria-pressed={Math.abs(gain - level * unit) < 0.01 * unit} onClick={() => setGain(level * unit)}>{label}</button>
        ))}
      </fieldset>
      <div className="title-actions">
        {value && <button type="button" className="btn big" onClick={() => { onRemove(); dialog.current?.close(); }}><Icon name="trash" />Törlés</button>}
        {value
          ? <button type="button" className="btn primary big" onClick={() => { onGain(gain); dialog.current?.close(); }}><Icon name="check" />Kész</button>
          : <button type="button" className="btn primary big" disabled={!media} onClick={() => { onAdd(media!, gain); dialog.current?.close(); }}><Icon name="check" />Beteszem ide: {formatTime(at)}</button>}
      </div>
    </dialog>
  );
}
