import { useEffect, useMemo, useRef, useState } from 'react';
import { adviceFor, type Cure, type Inspection } from '../model/advice';
import { search } from '../model/search';
import type { Clip, Source } from '../model/types';
import { Icon, type IconName } from './icons';
import type { SaveTab } from './SaveDialog';
import { ALL_TOOLS, TOOL_GROUPS, type ToolId, type ToolInfo, type Habits, type ToolState } from './tools';
import { IN_SAVE, TOOL_WORDS } from './toolWords';
import { useInspections } from './useAdvice';

interface Props {
  clips: readonly Clip[];
  sources: ReadonlyMap<string, Source>;
  /** Ami hiányzik belőle, az ezen az eszközön nem érhető el. */
  states: Partial<Record<ToolId, ToolState>>;
  pins: readonly ToolId[];
  onPins: (pins: readonly ToolId[]) => void;
  habits: Habits;
  /** Ami a videóról ránézésre is tudható. */
  facts: Parameters<typeof adviceFor>[1];
  /** A javaslat elfogadása; `sourceId`, ha egy felvételről szól. */
  onAdvice: (cure: Cure, sourceId: string | null) => void;
  onSaveTab: (tab: SaveTab) => void;
  onClose: () => void;
}

const CURES: Record<Cure, { icon: IconName; name: string; tool: ToolId | null }> = {
  tidy: { icon: 'wand', name: 'Rendbetétel', tool: 'tidy' },
  steady: { icon: 'steady', name: 'Remegés elsimítása', tool: 'steady' },
  grain: { icon: 'grain', name: 'Szemcsés kép tisztítása', tool: 'grain' },
  light: { icon: 'look', name: 'Automatikus képjavítás', tool: null },
  frame: { icon: 'frame', name: 'Kép alakja és szélei', tool: 'frame' },
  proxy: { icon: 'proxy', name: 'Könnyű előnézet', tool: 'proxy' },
  scenes: { icon: 'scenes', name: 'Jelenetekre darabolás', tool: 'scenes' },
};

/** Az összes eszköz egy helyen, elmagyarázva. Amit gyakran használ valaki, azt innen kiteheti az eszköztárra. */
export function ToolsDialog({ clips, sources, states, pins, onPins, habits, facts, onAdvice, onSaveTab, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState('');
  useEffect(() => dialog.current?.showModal(), []);
  const here = ALL_TOOLS.filter(({ id }) => states[id]).map(({ id }) => id);
  const all = here.every((id) => pins.includes(id));
  const found = useInspections(clips, sources);
  /** Amit sosem nyitott meg, nincs kitűzve, és ebben a videóban sincs benne. */
  const unused = here.filter((id) => !habits.opened.includes(id) && !pins.includes(id) && !states[id]!.used);
  const away = new Set(here.filter((id) => habits.hidden.includes(id) && !pins.includes(id) && !states[id]!.used));
  const [asked, setAsked] = useState(true);
  const offer = asked && habits.hidden.length === 0 && unused.length >= 10 && habits.settled();
  const hits = useMemo(() => search([
    ...ALL_TOOLS.filter(({ id }) => states[id]).map((tool) => ({ ...tool, words: TOOL_WORDS[tool.id] })),
    ...IN_SAVE.map((item, i) => ({ ...item, id: `mentes-${i}` as const })),
  ], query), [query, states]);

  const row = (tool: ToolInfo) => {
    const { id, icon, name, about } = tool;
    const state = states[id];
    if (!state) return null;
    const pinned = pins.includes(id);
    return (
      <li key={id}>
        <button type="button" className="tool-row" disabled={!!state.blocked} aria-labelledby={`tool-${id}`} aria-describedby={`about-${id}`} onClick={() => { habits.open(id); state.run(); }}>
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
  };

  return (
    <dialog ref={dialog} className="sheet wide tall" aria-labelledby="tools-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="tools-title">Több eszköz</h2>
        <button type="button" className="icon-btn" aria-label="Bezárás" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
      </div>
      <label className="tool-search">
        <Icon name="search" size={20} />
        <input type="search" value={query} placeholder="Mit szeretnél? Például: halk, zaj, nyíl" aria-label="Keresés az eszközök között" onChange={(e) => setQuery(e.target.value)} />
      </label>
      {query.trim() ? (
        hits.length === 0 ? <p className="note" role="status">Erre nem találtam eszközt. Próbáld másik szóval.</p> : (
          <ul className="tool-hits" aria-label="Találatok">
            {hits.map((hit) => ('tab' in hit ? (
              <li key={hit.id}>
                <button type="button" className="tool-row" aria-labelledby={hit.id} onClick={() => onSaveTab(hit.tab)}>
                  <Icon name={hit.icon} />
                  <span><strong><span id={hit.id}>{hit.name}</span></strong><span>{hit.about}</span></span>
                </button>
              </li>
            ) : row(hit)))}
          </ul>
        )
      ) : (
        <>
          <Suggestions found={found} facts={facts} states={states} busy={clips.length > 0} onAdvice={onAdvice} />
          {offer && (
            <section className="advice" aria-label="Rendrakás">
              <h3>Túl hosszú a lista?</h3>
              <p className="note">{unused.length} eszközt még sosem nyitottál meg. Elrejthetem őket; a kereső ezután is megtalálja mindet.</p>
              <div className="report-actions">
                <button type="button" className="choice" onClick={() => habits.hide(unused)}>Elrejtem, amit nem használok</button>
                <button type="button" className="choice" onClick={() => setAsked(false)}>Most nem</button>
              </div>
            </section>
          )}
          <p className="note">Koppints arra, amit használnál. Amit gyakran kell, azt a gombostűvel kiteheted az eszköztárra.</p>
          <div className="tool-groups">
            {TOOL_GROUPS.map(({ name: group, tools }) => ({ group, shown: tools.filter(({ id }) => states[id] && !away.has(id)) })).map(({ group, shown }) => shown.length > 0 && (
              <section key={group} aria-label={group}>
                <h3>{group}</h3>
                <ul>{shown.map(row)}</ul>
              </section>
            ))}
          </div>
          {away.size > 0
            ? <p className="note hidden-tools"><Icon name="hide" size={20} /><span>{away.size} eszköz rejtve, mert még sosem használtad. A kereső ezeket is megtalálja. <button type="button" className="link" onClick={() => habits.hide([])}>Mindet mutasd</button></span></p>
            : !offer && unused.length > 0 && unused.length < here.length && <button type="button" className="choice" onClick={() => habits.hide(unused)}>Elrejtem, amit még sosem nyitottam meg ({unused.length})</button>}
          <button type="button" className="choice" onClick={() => onPins(all ? [] : here)}>{all ? 'Csak az alapgombok maradjanak kint' : 'Mindet kiteszem az eszköztárra'}</button>
        </>
      )}
    </dialog>
  );
}

/** Pár eszköz, ami épp ezen a videón segítene. */
function Suggestions({ found, facts, states, busy, onAdvice }: Pick<Props, 'facts' | 'states' | 'onAdvice'> & { found: ReadonlyMap<string, Inspection> | null; busy: boolean }) {
  if (!busy) return null;
  const used = new Set((Object.keys(CURES) as Cure[]).filter((cure) => {
    const { tool } = CURES[cure];
    if (!tool) return false;
    // Ezek a kijelölt darabra szólnak; a javaslat maga áll rá a megfelelőre.
    if (cure === 'steady' || cure === 'grain') return typeof VideoEncoder === 'undefined';
    return !states[tool] || states[tool].used || !!states[tool].blocked;
  }));
  const list = found && adviceFor(found, facts, used);
  if (list?.length === 0 && ![...found!.values()].some(({ picture, sound }) => picture || sound)) return null;
  return (
    <section className="advice" aria-label="Ehhez a videóhoz ajánlom" aria-live="polite">
      <h3>Ehhez a videóhoz ajánlom</h3>
      {!list ? <p className="note">Megnézem, mi segítene rajta…</p> : list.length === 0 ? <p className="note">Nem látok rajta olyat, amin segíteni kellene.</p> : (
        <ul>
          {list.map(({ cure, why, sourceId }) => (
            <li key={cure}>
              <button type="button" className="tool-row" aria-label={`Ajánlott: ${CURES[cure].name}`} aria-describedby={`why-${cure}`} onClick={() => onAdvice(cure, sourceId)}>
                <Icon name={CURES[cure].icon} />
                <span><strong>{CURES[cure].name}</strong><span id={`why-${cure}`}>{why}</span></span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
