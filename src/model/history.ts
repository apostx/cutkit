import type { Clip } from './types';

export interface History {
  past: Clip[][];
  present: Clip[];
  future: Clip[][];
}

export type HistoryAction =
  | { type: 'commit'; clips: Clip[] }
  /** Másik vágás megnyitása, vagy üres listával visszatérés a kezdőlapra. */
  | { type: 'open'; clips: Clip[] }
  | { type: 'undo' }
  | { type: 'redo' };

const LIMIT = 200;
export const emptyHistory: History = { past: [], present: [], future: [] };

export function historyReducer(state: History, action: HistoryAction): History {
  switch (action.type) {
    case 'commit':
      if (action.clips === state.present) return state;
      return { past: [...state.past, state.present].slice(-LIMIT), present: action.clips, future: [] };
    case 'open':
      return action.clips.length ? { past: [[]], present: action.clips, future: [] } : emptyHistory;
    case 'undo': {
      const previous = state.past[state.past.length - 1];
      if (!previous) return state;
      return { past: state.past.slice(0, -1), present: previous, future: [state.present, ...state.future] };
    }
    case 'redo': {
      const [next, ...rest] = state.future;
      if (!next) return state;
      return { past: [...state.past, state.present], present: next, future: rest };
    }
  }
}
