'use client';

import type { BoardDocument } from '@pika-tactics/tactical-engine';
import { Button, SideBadge, cn } from '@pika-tactics/ui';
import { ChevronLeft, ChevronRight, Play, Square } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import type { Locale } from '@pika-tactics/types';
import type { MapDetail } from '@/lib/api-types';
import { LevelSwitch, mapLevels } from '../board/level-switch';
import {
  BoardStoreContext,
  createBoardStore,
  useBoard,
  useBoardApi,
  useTrack,
} from '../board/store';
import { usePlayback } from '../board/use-playback';

const BoardStage = dynamic(() => import('../board/board-stage'), {
  ssr: false,
  loading: () => <div className="size-full animate-pulse bg-bg-2" />,
});

export interface StrategySnapshotView {
  title: string;
  description: string | null;
  mapSlug: string;
  side: 'T' | 'CT';
  tags: string[];
  document: unknown;
}

/**
 * Stratégie publiée : instantané lu localement, sans document collaboratif
 * (ni connexion temps réel, ni présence). Navigation de phase en phase.
 */
export function SnapshotStrategy({
  strategy,
  map,
  locale,
  className,
}: {
  strategy: StrategySnapshotView;
  map: MapDetail;
  locale: Locale;
  className?: string;
}) {
  const [store] = useState(() =>
    createBoardStore({
      document: strategy.document as BoardDocument,
      revision: 1,
      readOnly: true,
      levels: mapLevels(map),
      meta: {
        title: strategy.title,
        side: strategy.side,
        status: 'PUBLISHED',
        description: strategy.description,
        tags: strategy.tags,
      },
    }),
  );
  return (
    <BoardStoreContext.Provider value={store}>
      <Viewer strategy={strategy} map={map} locale={locale} className={className} />
    </BoardStoreContext.Provider>
  );
}

function Viewer({
  strategy,
  map,
  locale,
  className,
}: {
  strategy: StrategySnapshotView;
  map: MapDetail;
  locale: Locale;
  className?: string;
}) {
  const t = useTranslations('briefing');
  const tb = useTranslations('board');
  const api = useBoardApi();
  const controls = usePlayback();
  const phaseIndex = useBoard((state) => state.phaseIndex);
  const playback = useBoard((state) => state.playback);
  const track = useTrack();
  const shown = playback ? playback.toIndex : phaseIndex;
  const count = track.phases.length;
  const phase = track.phases[shown];
  return (
    <div className={cn('grid gap-3 lg:grid-cols-[minmax(0,1fr)_18rem]', className)}>
      <div className="grid gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <SideBadge side={strategy.side} />
          <span className="text-sm text-fg-2">{map.name[locale]}</span>
          <LevelSwitch className="ml-auto" />
        </div>
        <div className="aspect-square max-h-[75dvh] w-full overflow-hidden rounded-md border border-line bg-bg">
          <BoardStage
            map={map}
            locale={locale}
            interactive={false}
            ariaLabel={tb('canvasLabel', { map: map.name[locale] })}
            textPlaceholder=""
            onLimit={() => undefined}
          />
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            aria-label={t('previous')}
            disabled={shown === 0 && !playback}
            onClick={() => {
              const state = api.getState();
              if (state.playback) controls.stop();
              else state.setPhase(state.phaseIndex - 1);
            }}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <Button
            size="sm"
            variant={playback ? 'primary' : 'secondary'}
            disabled={count < 2}
            onClick={() => (playback ? controls.stop() : controls.play())}
          >
            {playback ? <Square aria-hidden /> : <Play aria-hidden />}
            {playback ? t('stop') : t('playAll')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label={t('next')}
            disabled={shown >= count - 1 && !playback}
            onClick={() => {
              const state = api.getState();
              if (state.playback) {
                const target = state.playback.toIndex;
                controls.stop();
                state.setPhase(target);
              } else if (state.phaseIndex < count - 1) {
                controls.play({ until: state.phaseIndex + 1 });
              }
            }}
          >
            <ChevronRight aria-hidden />
          </Button>
        </div>
      </div>
      <aside aria-label={t('phaseNotes')} className="rounded-md border border-line bg-bg-2 p-4">
        <p className="font-mono text-xs text-fg-2">
          {t('phaseOf', { current: shown + 1, total: count })}
        </p>
        <h3
          aria-live="polite"
          className="mt-1 font-display text-2xl font-bold uppercase tracking-wide text-fg"
        >
          {phase?.name}
        </h3>
        {phase?.notes ? (
          <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-fg">{phase.notes}</p>
        ) : (
          <p className="mt-3 text-sm text-fg-3">{t('noNotes')}</p>
        )}
        <ol aria-label={t('steps')} className="mt-4 grid gap-1 border-t border-line pt-3">
          {track.phases.map((item, index) => (
            <li key={item.id}>
              <button
                type="button"
                aria-current={index === shown ? 'step' : undefined}
                onClick={() => {
                  controls.stop();
                  api.getState().setPhase(index);
                }}
                className={cn(
                  'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                  index === shown
                    ? 'bg-accent/15 text-fg'
                    : 'text-fg-2 hover:bg-raised hover:text-fg',
                )}
              >
                <span
                  className={cn('font-mono text-xs', index === shown ? 'text-accent' : 'text-fg-3')}
                >
                  {index + 1}
                </span>
                <span className="truncate">{item.name}</span>
              </button>
            </li>
          ))}
        </ol>
      </aside>
    </div>
  );
}
