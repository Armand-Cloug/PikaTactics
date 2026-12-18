'use client';

import { useEffect, useRef } from 'react';
import type { StoreApi } from 'zustand';
import type { BoardState } from '../board/store';
import { collabUrl, startBoardSession, type BoardSession, type SessionMode } from './board-session';
import type { SessionRef } from './session-context';

/**
 * Ouvre la session collaborative le temps du montage. Retourne une
 * référence stable (la session est créée après le premier rendu).
 */
export function useBoardSession(options: {
  store: StoreApi<BoardState>;
  url: string | null;
  strategyId: string;
  epoch: number;
  mode: SessionMode;
  onStale: () => void;
  onMeta?: () => void;
}): SessionRef {
  const sessionRef = useRef<BoardSession | null>(null);
  // Rappels lus à l'exécution : leur identité peut changer à chaque rendu.
  const callbacksRef = useRef({ onStale: options.onStale, onMeta: options.onMeta });
  useEffect(() => {
    callbacksRef.current = { onStale: options.onStale, onMeta: options.onMeta };
  });
  const { store, url, strategyId, epoch, mode } = options;
  useEffect(() => {
    const session = startBoardSession({
      url: collabUrl(url),
      strategyId,
      epoch,
      mode,
      store,
      onStale: () => callbacksRef.current.onStale(),
      onMeta: () => callbacksRef.current.onMeta?.(),
    });
    sessionRef.current = session;
    return () => {
      sessionRef.current = null;
      session.destroy();
    };
  }, [store, url, strategyId, epoch, mode]);
  return sessionRef;
}
