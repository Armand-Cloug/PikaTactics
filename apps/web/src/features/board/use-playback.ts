'use client';

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { getTrack } from '@pika-tactics/tactical-engine';
import { useBoardApi } from './store';

/** Préférence du système ou du profil (« Réduire les animations »). */
function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    (window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      document.querySelector('[data-reduced-motion="true"]') !== null)
  );
}

/**
 * Lecture de la timeline : enchaîne les transitions de la phase courante
 * jusqu'à la dernière (ou jusqu'à `until`). Chaque transition dure la durée
 * de la phase d'arrivée. Mouvement réduit : pas d'interpolation, la phase
 * suivante s'affiche une fois la durée écoulée.
 */
export function usePlayback() {
  const api = useBoardApi();
  const frame = useRef<number | null>(null);

  const stop = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    const { playback } = api.getState();
    // Arrêt en cours de transition : on reste sur la phase de départ.
    if (playback) api.getState().setPlayback(null);
  }, [api]);

  const play = useCallback(
    (options: { from?: number; until?: number } = {}) => {
      stop();
      const state = api.getState();
      const phases = getTrack(state.history.present, state.branchId).phases;
      const last = Math.min(options.until ?? phases.length - 1, phases.length - 1);
      let start = options.from ?? state.phaseIndex;
      if (start >= last) start = 0;
      if (last <= start) return;
      if (start !== state.phaseIndex) state.setPhase(start);
      const reduced = prefersReducedMotion();
      let toIndex = start + 1;
      let began = performance.now();
      let started = false;

      const tick = (now: number) => {
        const current = api.getState();
        // Interrompue ailleurs (modification, annulation, choix d'une phase).
        if (started && !current.playback) {
          frame.current = null;
          return;
        }
        started = true;
        const duration =
          getTrack(current.history.present, current.branchId).phases[toIndex]?.duration ?? 0;
        const elapsed = now - began;
        const progress = duration === 0 ? 1 : Math.min(1, elapsed / duration);
        current.setPlayback({ toIndex, progress: reduced && progress < 1 ? 0 : progress });
        if (progress >= 1) {
          if (toIndex >= last) {
            frame.current = null;
            current.setPhase(toIndex);
            return;
          }
          toIndex += 1;
          began = now;
        }
        frame.current = requestAnimationFrame(tick);
      };
      frame.current = requestAnimationFrame(tick);
    },
    [api, stop],
  );

  useEffect(() => stop, [stop]);

  return useMemo(() => ({ play, stop }), [play, stop]);
}
