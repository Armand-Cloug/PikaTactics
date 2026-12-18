'use client';

import {
  DOCUMENT_LIMITS,
  addBranch,
  addPhase,
  isBranchOrigin,
} from '@pika-tactics/tactical-engine';
import { Button, NativeSelect, Tooltip, cn } from '@pika-tactics/ui';
import { ChevronLeft, ChevronRight, GitBranch, Play, Plus, Square } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef } from 'react';
import { selectDocument, useBoard, useBoardApi, useTrack } from './store';
import type { usePlayback } from './use-playback';

/**
 * Barre de timeline sous le plateau : lecture, navigation, choix de la ligne
 * (principale ou variante) et liste des phases de cette ligne. Les réglages
 * de la phase et de la variante sont dans le panneau latéral.
 */
export function TimelineBar({ controls }: { controls: ReturnType<typeof usePlayback> }) {
  const t = useTranslations('board.timeline');
  const tb = useTranslations('board.branches');
  const api = useBoardApi();
  const document = useBoard(selectDocument);
  const phaseIndex = useBoard((state) => state.phaseIndex);
  const branchId = useBoard((state) => state.branchId);
  const playback = useBoard((state) => state.playback);
  const readOnly = useBoard((state) => state.readOnly);
  const track = useTrack();
  const listRef = useRef<HTMLOListElement>(null);
  const lineId = useId();
  const count = track.phases.length;
  const shown = playback ? playback.toIndex : phaseIndex;
  const inBranch = track.branch !== null && shown >= track.shared - 1;
  const ownList = inBranch && track.branch ? track.branch.phases : document.phases;
  const full = ownList.length >= DOCUMENT_LIMITS.phases;
  // Une variante part d'une phase de la ligne principale.
  const canBranch = !track.branch || shown < track.shared;
  const branchesFull = document.branches.length >= DOCUMENT_LIMITS.branches;

  // Garde la phase affichée visible quand la liste défile.
  useEffect(() => {
    const item = listRef.current?.querySelector<HTMLElement>(`[data-phase="${shown}"]`);
    item?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [shown]);

  function add() {
    const state = api.getState();
    const result = addPhase(
      state.history.present,
      state.phaseIndex,
      t('newPhase', { number: count + 1 }),
      state.branchId,
    );
    state.apply(result.document);
    state.setPhase(result.index);
  }

  function branch() {
    const state = api.getState();
    const current = state.history.present;
    const origin = track.phases[shown];
    if (!origin) return;
    const result = addBranch(
      current,
      origin.id,
      tb('newBranch', { number: current.branches.length + 1 }),
      tb('newPhase'),
    );
    if (!result.branchId) return;
    state.apply(result.document);
    state.setBranch(result.branchId);
  }

  return (
    <div
      role="group"
      aria-label={t('label')}
      className="flex min-h-12 shrink-0 flex-wrap items-center gap-1.5 border-t border-line bg-bg-2 px-2 py-1.5"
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
      {document.branches.length > 0 ? (
        <>
          <label htmlFor={lineId} className="sr-only">
            {tb('label')}
          </label>
          <NativeSelect
            id={lineId}
            className="h-8 w-auto max-w-40 text-sm"
            value={branchId ?? ''}
            onChange={(event) => api.getState().setBranch(event.target.value || null)}
          >
            <option value="">{tb('main')}</option>
            {document.branches.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </NativeSelect>
        </>
      ) : null}
      <span className="hidden px-1 font-mono text-xs text-fg-2 sm:inline" aria-live="polite">
        {t('position', { current: shown + 1, total: count })}
      </span>
      <ol
        ref={listRef}
        aria-label={t('phases')}
        className="order-last flex w-full min-w-0 items-center gap-1 overflow-x-auto py-1 [scrollbar-width:thin] md:order-none md:w-auto md:flex-1"
      >
        {track.phases.map((phase, index) => {
          const active = index === shown;
          const shared = track.branch !== null && index < track.shared;
          const origin = !track.branch && isBranchOrigin(document, phase.id);
          return (
            <li key={phase.id} data-phase={index} className="shrink-0">
              <button
                type="button"
                aria-current={active ? 'step' : undefined}
                title={origin ? `${phase.name} · ${tb('origin')}` : phase.name}
                onClick={() => api.getState().setPhase(index)}
                className={cn(
                  'relative flex h-8 max-w-44 items-center gap-1.5 overflow-hidden rounded-md border px-2.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                  shared && 'border-dashed',
                  active
                    ? 'border-accent bg-accent/15 text-fg'
                    : 'border-line text-fg-2 hover:border-line-strong hover:text-fg',
                )}
              >
                <span className={cn('font-mono text-xs', active ? 'text-accent' : 'text-fg-3')}>
                  {index + 1}
                </span>{' '}
                <span className="truncate">{phase.name}</span>
                {origin ? <GitBranch aria-hidden className="size-3.5 shrink-0 text-fg-3" /> : null}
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
        <div className="ml-auto flex gap-1.5 md:ml-0">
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
          <Tooltip
            content={
              branchesFull
                ? tb('limit', { max: DOCUMENT_LIMITS.branches })
                : canBranch
                  ? tb('addHint')
                  : tb('addDisabled')
            }
          >
            <Button
              size="sm"
              variant="ghost"
              disabled={!canBranch || branchesFull || Boolean(playback)}
              onClick={branch}
              aria-label={tb('addLabel')}
            >
              <GitBranch aria-hidden />
              <span className="hidden md:inline">{tb('add')}</span>
            </Button>
          </Tooltip>
        </div>
      ) : null}
    </div>
  );
}
