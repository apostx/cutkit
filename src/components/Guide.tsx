import { useEffect, useState } from 'react';
import { GUIDES, type GuideKind, type GuideStep, type GuideView } from './guides';
import { Icon } from './icons';

interface Props {
  kind: GuideKind;
  view: GuideView;
  /** Ami ezen az eszközön nem érhető el, annak a gombja nem látszik. */
  available: (action: NonNullable<GuideStep['actions']>[number]) => boolean;
  onAction: (action: NonNullable<GuideStep['actions']>[number]) => void;
  onClose: () => void;
}

/** Lépésről lépésre végigvezet: egyszerre egy teendő, és a hozzá tartozó gomb. */
export function Guide({ kind, view, available, onAction, onClose }: Props) {
  const { name, steps } = GUIDES[kind];
  const [index, setIndex] = useState(0);
  const step = steps[index];
  const last = index === steps.length - 1;
  const done = step.done?.(view) ?? false;
  useEffect(() => { if (done) setIndex((i) => Math.min(steps.length - 1, i + 1)); }, [done, index, steps.length]);

  return (
    <section className="guide" aria-label={name}>
      <div aria-live="polite">
        <strong><span>{index + 1}/{steps.length}</span>{step.title}</strong>
        <p>{step.text}</p>
      </div>
      <div className="guide-actions">
        {step.actions?.filter(available).map((action) => <button type="button" key={action.label} className="choice strong" onClick={() => onAction(action)}>{action.label}</button>)}
        {index > 0 && !step.done && <button type="button" className="choice" onClick={() => setIndex(index - 1)}>Vissza</button>}
        {!step.done && <button type="button" className="choice" onClick={() => (last ? onClose() : setIndex(index + 1))}>{last ? 'Kész vagyok' : 'Tovább'}</button>}
        <button type="button" className="icon-btn" aria-label={`${name} bezárása`} onClick={onClose}><Icon name="close" size={20} /></button>
      </div>
    </section>
  );
}
