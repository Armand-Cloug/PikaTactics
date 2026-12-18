'use client';

import { DOCUMENT_LIMITS, addPhase } from '@pika-tactics/tactical-engine';
import { Button, Tooltip, cn } from '@pika-tactics/ui';
import { ChevronLeft, ChevronRight, Play, Plus, Square } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';
import { selectDocument, useBoard, useBoardApi } from './store';
import type { usePlayback } from './use-playback';

/**
 * Barre de timeline sous le plateau : lecture, navigation et liste des
 * phases. Les réglages de la phase (nom, durée, notes) sont dans le panneau
 * latéral.
 */
export function TimelineBar({ controls }: { controls: ReturnType<typeof usePlayback> }) {
  const t = useTranslations('board.timeline');
  const api = useBoardApi();
  const document = useBoard(selectDocument);
  const phaseIndex = useBoard((state) => state.phaseIndex);
  const playback = useBoard((state) => state.playback);
  const readOnly = useBoard((state) => state.readOnly);
  const listRef = useRef<HTMLOListElement>(null);
  const count = document.phases.length;
  const shown = playback ? playback.toIndex : phaseIndex;
  const full = count >= DOCUMENT_LIMITS.phases;

  // Garde la phase affichée visible quand la liste défile.
  useEffect(() => {
    const item = listRef.current?.querySelector<HTMLElement>(`[data-phase="${shown}"]`);
    item?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [shown]);

  function add() {
    const state = api.getState();
    const current = state.history.present;
    const result = addPhase(
      current,
      state.phaseIndex,
      t('newPhase', { number: current.phases.length + 1 }),
    );
    state.apply(result.document);
    state.setPhase(result.index);
  }

  return (
    <div
      role="group"
      aria-label={t('label')}
      className="flex h-12 shrink-0 items-center gap-1.5 border-t border-line bg-bg-2 px-2"
    >
      <Tooltip content={`${playback ? t('stop') : t('play')} (K)`}>
        <Button
          size="icon"
          variant={playback ? 'primary' : 'secondary'}
          className="size-8"
          aria-label={playback ? t('stop') : t('play')}
          disabled={count < 2}
          onClick={() => (playback ? controls.stop() : controls.play())}
        >
          {playback ? <Square aria-hidden /> : <Play aria-hidden />}
        </Button>
      </Tooltip>
      <Tooltip content={`${t('previous')} (Page ↑)`}>
        <Button
          size="icon"
          variant="ghost"
          className="size-8"
          aria-label={t('previous')}
          disabled={shown === 0}
          onClick={() => api.getState().setPhase(shown - 1)}
        >
          <ChevronLeft aria-hidden />
        </Button>
      </Tooltip>
      <Tooltip content={`${t('next')} (Page ↓)`}>
        <Button
          size="icon"
          variant="ghost"
          className="size-8"
          aria-label={t('next')}
          disabled={shown >= count - 1}
          onClick={() => api.getState().setPhase(shown + 1)}
        >
          <ChevronRight aria-hidden />
        </Button>
      </Tooltip>
      <span className="hidden px-1 font-mono text-xs text-fg-2 sm:inline" aria-live="polite">
        {t('position', { current: shown + 1, total: count })}
      </span>
      <ol
        ref={listRef}
        aria-label={t('phases')}
        className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-1 [scrollbar-width:thin]"
      >
        {document.phases.map((phase, index) => {
          const active = index === shown;
          return (
            <li key={phase.id} data-phase={index} className="shrink-0">
              <button
                type="button"
                aria-current={active ? 'step' : undefined}
                title={phase.name}
                onClick={() => api.getState().setPhase(index)}
                className={cn(
                  'relative flex h-8 max-w-44 items-center gap-1.5 overflow-hidden rounded-md border px-2.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                  active
                    ? 'border-accent bg-accent/15 text-fg'
                    : 'border-line text-fg-2 hover:border-line-strong hover:text-fg',
                )}
              >
                <span className={cn('font-mono text-xs', active ? 'text-accent' : 'text-fg-3')}>
                  {index + 1}
                </span>{' '}
                <span className="truncate">{phase.name}</span>
                {playback && playback.toIndex === index ? (
                  <span
                    aria-hidden
                    className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-accent"
                    style={{ transform: `scaleX(${playback.progress})` }}
                  />
                ) : null}
              </button>
            </li>
          );
        })}
      </ol>
      {!readOnly ? (
        <Tooltip content={full ? t('limit', { max: DOCUMENT_LIMITS.phases }) : t('addHint')}>
          <Button
            size="sm"
            variant="secondary"
            disabled={full || Boolean(playback)}
            onClick={add}
            aria-label={t('addLabel')}
          >
            <Plus aria-hidden />
            <span className="hidden md:inline">{t('add')}</span>
          </Button>
        </Tooltip>
      ) : null}
    </div>
  );
}
