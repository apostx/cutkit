import { useEffect, useMemo, useRef } from 'react';
import { formatTime } from '../model/format';
import type { History } from '../model/history';
import { stepsOf } from '../model/steps';
import { Icon } from './icons';

interface Props {
  history: History;
  onJump: (to: number) => void;
  onClose: () => void;
}

/** A munka lépései: bármelyikre vissza lehet ugrani, és onnan előre is. */
export function StepsDialog({ history, onJump, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const here = useRef<HTMLLIElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    here.current?.scrollIntoView({ block: 'center' });
  }, []);
  const steps = useMemo(() => stepsOf(history).reverse(), [history]);
  const current = history.past.length;

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="steps-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="steps-title">Lépések</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <p className="note">Koppints egy lépésre, és a videó olyan lesz, amilyen utána volt. A későbbi lépések megmaradnak, amíg nem módosítasz valamit.</p>
      <ol className="steps" reversed>
        {steps.map(({ index, label, length }) => (
          <li key={index} ref={index === current ? here : undefined}>
            <button type="button" aria-current={index === current ? 'step' : undefined} className={index > current ? 'later' : ''} onClick={() => onJump(index)}>
              <strong>{label}</strong>
              <span>{index === current ? 'Most itt tartasz' : formatTime(length, false)}</span>
            </button>
          </li>
        ))}
      </ol>
    </dialog>
  );
}
