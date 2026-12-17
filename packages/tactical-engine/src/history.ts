import type { BoardDocument } from './document';

/** Historique d'instantanés immuables (annuler / rétablir). */
export interface History {
  past: readonly BoardDocument[];
  present: BoardDocument;
  future: readonly BoardDocument[];
}

export const HISTORY_LIMIT = 100;

export function createHistory(document: BoardDocument): History {
  return { past: [], present: document, future: [] };
}

/** Enregistre un nouvel état ; un état identique n'est pas empilé. */
export function commit(history: History, next: BoardDocument, limit = HISTORY_LIMIT): History {
  if (next === history.present) return history;
  const past = [...history.past, history.present];
  return { past: past.slice(Math.max(0, past.length - limit)), present: next, future: [] };
}

export function undo(history: History): History {
  const previous = history.past.at(-1);
  if (!previous) return history;
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
  };
}

export function redo(history: History): History {
  const [next, ...future] = history.future;
  if (!next) return history;
  return { past: [...history.past, history.present], present: next, future };
}

export const canUndo = (history: History) => history.past.length > 0;
export const canRedo = (history: History) => history.future.length > 0;
