import { useEffect, useRef, useState } from 'react';
import { formatSpeed, formatTime } from '../model/format';
import { SPEEDS, canSpeed, clipLength, isMuted, speedOf } from '../model/timeline';
import type { Clip } from '../model/types';
import { Icon } from './icons';

interface Props {
  clip: Clip;
  name: string;
  hasAudio: boolean;
  onSpeed: (speed: number) => void;
  onClose: () => void;
}

export function SpeedDialog({ clip, name, hasAudio, onSpeed, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const before = speedOf(clip);
  const [speed, setSpeed] = useState(before === 1 ? SPEEDS.find((s) => s >= 4 && canSpeed(clip, s)) ?? 1 : before);
  useEffect(() => dialog.current?.showModal(), []);

  const sound = !hasAudio || clip.muted ? null
    : speed === 1 ? 'A hang is az eredeti lesz.'
      : speed < 1 ? 'Lassítva a darab néma. Szép, folyamatos lassításhoz 60 vagy 120 képkockás felvétel kell, különben kicsit darabos.'
        : isMuted({ muted: false, speed }) ? 'Ennél a sebességnél a hang már nem érthető, ezért a darab néma lesz.'
          : 'A beszéd is gyorsabb lesz, de a hangmagassága megmarad.';

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="speed-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="speed-title">Sebesség</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <fieldset className="sizes speeds">
        <legend>{name} sebessége</legend>
        {SPEEDS.map((s) => (
          <button type="button" key={s} aria-pressed={s === speed} disabled={!canSpeed(clip, s)} onClick={() => setSpeed(s)}>{formatSpeed(s)}</button>
        ))}
      </fieldset>
      <div className="outcome" aria-live="polite">
        <p><strong>{formatTime(clipLength(clip))}</strong><Icon name="right" size={26} /><strong>{formatTime(clipLength({ ...clip, speed }))}</strong></p>
        {sound && <p className="note">{sound}</p>}
      </div>
      <p className="note">Az egész darabra érvényes. Ha csak egy részét állítanád át, előbb vágd ketté az elejénél és a végénél.</p>
      <button type="button" className="btn accent big" disabled={speed === before} onClick={() => { onSpeed(speed); dialog.current?.close(); }}>
        <Icon name="speed" />{speed === 1 ? 'Eredeti sebesség' : speed < 1 ? 'Lassítom' : 'Gyorsítom'}
      </button>
    </dialog>
  );
}
