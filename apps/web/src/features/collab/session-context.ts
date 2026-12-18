'use client';

import { createContext, useContext, type RefObject } from 'react';
import type { BoardSession } from './board-session';

/** Session collaborative courante (référence stable, sans rendu à chaque changement). */
export type SessionRef = RefObject<BoardSession | null>;

export const SessionContext = createContext<SessionRef>({ current: null });

export function useSession(): SessionRef {
  return useContext(SessionContext);
}
