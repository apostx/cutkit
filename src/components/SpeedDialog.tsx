import { useEffect, useRef, useState } from 'react';
import { formatSpeed, formatTime } from '../model/format';
import { GENTLE_SPEEDS, SPEEDS, canSpeed, clipLength, isGentle, isMuted, gentlePace, speedOf, totalDuration } from '../model/timeline';
import type { Clip } from '../model/types';
import { Icon } from './icons';

interface Props {
  clips: readonly Clip[];
  clip: Clip;
  name: string;
  hasAudio: boolean;
  /** `everywhere`: finom gyorsításnál az egész videóra. */
  onSpeed: (speed: number, everywhere: boolean) => void;
  onClose: () => void;
}

export function SpeedDialog({ clips, clip, name, hasAudio, onSpeed, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const before = speedOf(clip);
  const [speed, setSpeed] = useState(before === 1 ? SPEEDS.find((s) => s >= 4 && canSpeed(clip, s)) ?? 1 : before);
  const [all, setAll] = useState(false);
  useEffect(() => dialog.current?.showModal(), []);
  /** Az egész videóra csak az érvényes, ami nem rontja el: a finom tempó. */
  const everywhere = all && isGentle(speed);
  const next = everywhere ? gentlePace(clips, speed) : null;
  const [was, will] = next ? [totalDuration(clips), totalDuration(next)] : [clipLength(clip), clipLength({ ...clip, speed })];
  const same = next ? next.every((c, i) => c === clips[i]) : speed === before;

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
      <fieldset className="sizes">
        <legend>Finoman, hogy pörgősebb legyen</legend>
        {GENTLE_SPEEDS.map((s) => (
          <button type="button" key={s} aria-pressed={s === speed} disabled={!canSpeed(clip, s)} onClick={() => setSpeed(s)}>+{Math.round((s - 1) * 100)}%</button>
        ))}
      </fieldset>
      {clips.length > 1 && isGentle(speed) && (
        <label className="check">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
          <span><strong>Az egész videóra</strong><span>Amit külön gyorsítottál vagy lassítottál, az intró és az álló kép marad, ahogy van.</span></span>
        </label>
      )}
      <div className="outcome" aria-live="polite">
        <p><strong>{formatTime(was)}</strong><Icon name="right" size={26} /><strong>{formatTime(will)}</strong></p>
        {sound && <p className="note">{sound}</p>}
      </div>
      <p className="note">{isGentle(speed) && speed > 1 ? 'Finom gyorsításnál a kép gyors mentéssel, minőségromlás nélkül is menthető.' : 'Az egész darabra érvényes.'} Ha csak egy részét állítanád át, előbb vágd ketté az elejénél és a végénél.</p>
      <button type="button" className="btn accent big" disabled={same} onClick={() => { onSpeed(speed, everywhere); dialog.current?.close(); }}>
        <Icon name="speed" />{speed === 1 ? 'Eredeti sebesség' : speed < 1 ? 'Lassítom' : 'Gyorsítom'}
      </button>
    </dialog>
  );
}
