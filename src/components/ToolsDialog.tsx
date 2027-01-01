import { useEffect, useRef } from 'react';
import { Icon } from './icons';
import { ALL_TOOLS, TOOL_GROUPS, type ToolId, type ToolState } from './tools';

interface Props {
  /** Ami hiányzik belőle, az ezen az eszközön nem érhető el. */
  states: Partial<Record<ToolId, ToolState>>;
  pins: readonly ToolId[];
  onPins: (pins: readonly ToolId[]) => void;
  onClose: () => void;
}

/** Az összes eszköz egy helyen, elmagyarázva. Amit gyakran használ valaki, azt innen kiteheti az eszköztárra. */
export function ToolsDialog({ states, pins, onPins, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  const here = ALL_TOOLS.filter(({ id }) => states[id]).map(({ id }) => id);
  const all = here.every((id) => pins.includes(id));

  return (
    <dialog ref={dialog} className="sheet wide" aria-labelledby="tools-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="tools-title">Több eszköz</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <p className="note">Koppints arra, amit használnál. Amit gyakran kell, azt a gombostűvel kiteheted az eszköztárra.</p>
      <div className="tool-groups">
        {TOOL_GROUPS.map(({ name: group, tools }) => (
          <section key={group} aria-label={group}>
            <h3>{group}</h3>
            <ul>
              {tools.map(({ id, icon, name, about }) => {
                const state = states[id];
                if (!state) return null;
                const pinned = pins.includes(id);
                return (
                  <li key={id}>
                    <button type="button" className="tool-row" disabled={!!state.blocked} aria-labelledby={`tool-${id}`} aria-describedby={`about-${id}`} onClick={state.run}>
                      <Icon name={state.icon ?? icon} />
                      <span>
                        <strong><span id={`tool-${id}`}>{state.name ?? name}</span>{state.used && <em>Használod</em>}</strong>
                        <span id={`about-${id}`}>{state.blocked ?? about}</span>
                      </span>
                    </button>
                    <button type="button" className="icon-btn pin" aria-label="Kitűzés az eszköztárra" aria-describedby={`tool-${id}`} aria-pressed={pinned}
                      title={pinned ? 'Leveszem az eszköztárról' : 'Kitűzöm az eszköztárra'} onClick={() => onPins(pinned ? pins.filter((p) => p !== id) : [...pins, id])}><Icon name="pin" size={20} /></button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      <button type="button" className="choice" onClick={() => onPins(all ? [] : here)}>{all ? 'Csak az alapgombok maradjanak kint' : 'Mindet kiteszem az eszköztárra'}</button>
    </dialog>
  );
}
