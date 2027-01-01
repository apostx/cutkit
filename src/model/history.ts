import { EMPTY_PROJECT, type Project } from './project';

export interface History {
  past: Project[];
  present: Project;
  future: Project[];
  /** Az utolsó módosítás fajtája, ha a következő ugyanolyan egy lépésnek számít vele. */
  merge: string | null;
}

export type Change = Partial<Project> | ((project: Project) => Partial<Project>);

export type HistoryAction =
  /** Azonos `merge` jelű, egymást követő módosítások (gépelés, csúszka húzása) egyszerre vonhatók vissza. */
  | { type: 'commit'; change: Change; merge?: string }
  /** Amit a program a felvételről tudott meg (szöveg, arcok). Nem a vágásról szól, ezért visszavonáskor is megmarad. */
  | { type: 'learn'; learn: (project: Project) => Partial<Pick<Project, 'transcript' | 'faces' | 'review'>> }
  /** Másik vágás megnyitása, vagy null-lal visszatérés a kezdőlapra. */
  | { type: 'open'; project: Project | null }
  | { type: 'undo' }
  /** Ugrás egy lépésre: az állapot sorszáma a legrégebbitől számolva. */
  | { type: 'jump'; to: number }
  | { type: 'redo' };

const LIMIT = 200;
export const emptyHistory: History = { past: [], present: EMPTY_PROJECT, future: [], merge: null };

export function historyReducer(state: History, action: HistoryAction): History {
  const { past, present, future } = state;
  switch (action.type) {
    case 'commit': {
      const change = typeof action.change === 'function' ? action.change(present) : action.change;
      if ((Object.keys(change) as (keyof Project)[]).every((key) => change[key] === present[key])) return state;
      const merge = action.merge ?? null;
      const same = merge !== null && merge === state.merge;
      return { past: same ? past : [...past, present].slice(-LIMIT), present: { ...present, ...change }, future: [], merge };
    }
    case 'learn': {
      const learned = action.learn(present);
      const add = (project: Project) => ({ ...project, ...learned });
      return { ...state, past: past.map(add), present: add(present), future: future.map(add) };
    }
    case 'open':
      return action.project ? { past: [EMPTY_PROJECT], present: action.project, future: [], merge: null } : emptyHistory;
    case 'jump': {
      const all = [...past, present, ...future];
      return all[action.to] && action.to !== past.length ? { past: all.slice(0, action.to), present: all[action.to], future: all.slice(action.to + 1), merge: null } : state;
    }
    case 'undo': {
      const previous = past[past.length - 1];
      return previous ? { past: past.slice(0, -1), present: previous, future: [present, ...future], merge: null } : state;
    }
    case 'redo': {
      const [next, ...rest] = future;
      return next ? { past: [...past, present], present: next, future: rest, merge: null } : state;
    }
  }
}
