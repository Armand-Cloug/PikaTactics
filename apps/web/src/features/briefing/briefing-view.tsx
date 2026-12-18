'use client';

import { getTrack, type BoardDocument } from '@pika-tactics/tactical-engine';
import type { Locale } from '@pika-tactics/types';
import { Button, NativeSelect, SideBadge, cn } from '@pika-tactics/ui';
import { ChevronLeft, ChevronRight, Maximize, Minimize, Play, Square, X } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';
import { Link } from '@/i18n/navigation';
import type { MapDetail, StrategyDetail } from '@/lib/api-types';
import {
  BoardStoreContext,
  createBoardStore,
  selectDocument,
  useBoard,
  useBoardApi,
  useTrack,
} from '../board/store';
import { LevelSwitch, mapLevels } from '../board/level-switch';
import { usePlayback } from '../board/use-playback';

const BoardStage = dynamic(() => import('../board/board-stage'), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse bg-bg-2" />,
});

function toggleFullscreen() {
  if (globalThis.document.fullscreenElement) void globalThis.document.exitFullscreen();
  else void globalThis.document.documentElement.requestFullscreen?.().catch(() => undefined);
}

/**
 * Briefing Mode : présentation plein écran et en lecture seule d'une
 * stratégie, phase par phase. « Suivante » joue la transition animée vers la
 * phase suivante ; notes de phase en grand ; navigation au clavier (flèches,
 * Page ↑/↓, Espace) compatible avec les télécommandes de présentation.
 */
export function BriefingView({
  strategy,
  document,
  map,
  mapName,
  locale,
}: {
  strategy: StrategyDetail;
  document: BoardDocument;
  map: MapDetail;
  mapName: string;
  locale: Locale;
}) {
  const [store] = useState(() =>
    createBoardStore({
      document,
      revision: strategy.revision,
      readOnly: true,
      levels: mapLevels(map),
      meta: {
        title: strategy.title,
        side: strategy.side,
        status: strategy.status,
        description: strategy.description,
        tags: strategy.tags,
      },
    }),
  );
  return (
    <BoardStoreContext.Provider value={store}>
      <Briefing strategy={strategy} map={map} mapName={mapName} locale={locale} />
    </BoardStoreContext.Provider>
  );
}

function Briefing({
  strategy,
  map,
  mapName,
  locale,
}: {
  strategy: StrategyDetail;
  map: MapDetail;
  mapName: string;
  locale: Locale;
}) {
  const t = useTranslations('briefing');
  const tb = useTranslations('board');
  const api = useBoardApi();
  const controls = usePlayback();
  const document = useBoard(selectDocument);
  const phaseIndex = useBoard((state) => state.phaseIndex);
  const branchId = useBoard((state) => state.branchId);
  const playback = useBoard((state) => state.playback);
  const track = useTrack();
  const lineId = useId();
  const [fullscreen, setFullscreen] = useState(false);
  const shown = playback ? playback.toIndex : phaseIndex;
  const count = track.phases.length;
  const phase = track.phases[shown];

  useEffect(() => {
    const sync = () => setFullscreen(Boolean(globalThis.document.fullscreenElement));
    globalThis.document.addEventListener('fullscreenchange', sync);
    return () => globalThis.document.removeEventListener('fullscreenchange', sync);
  }, []);

  useEffect(() => {
    const next = () => {
      const state = api.getState();
      if (state.playback) {
        // Transition en cours : on l'achève immédiatement.
        const target = state.playback.toIndex;
        controls.stop();
        state.setPhase(target);
        return;
      }
      const total = getTrack(state.history.present, state.branchId).phases.length;
      if (state.phaseIndex < total - 1) controls.play({ until: state.phaseIndex + 1 });
    };
    const previous = () => {
      const state = api.getState();
      if (state.playback) controls.stop();
      else state.setPhase(state.phaseIndex - 1);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)
      ) {
        return;
      }
      const state = api.getState();
      const key = event.key;
      if (key === 'ArrowRight' || key === 'PageDown' || key === ' ' || key === 'ArrowDown') {
        event.preventDefault();
        next();
      } else if (key === 'ArrowLeft' || key === 'PageUp' || key === 'ArrowUp') {
        event.preventDefault();
        previous();
      } else if (key === 'Home') {
        event.preventDefault();
        state.setPhase(0);
      } else if (key === 'End') {
        event.preventDefault();
        state.setPhase(getTrack(state.history.present, state.branchId).phases.length - 1);
      } else if (key === 'k' || key === 'K' || key === 'p' || key === 'P') {
        event.preventDefault();
        if (state.playback) controls.stop();
        else controls.play();
      } else if (key === 'f' || key === 'F') {
        event.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [api, controls]);

  return (
    <div className="flex h-dvh flex-col bg-bg text-fg">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-bg-2 px-3 py-2">
        <Button asChild variant="ghost" size="sm">
          <Link href={`/board/${strategy.id}`}>
            <X aria-hidden />
            <span className="sr-only sm:not-sr-only">{t('exit')}</span>
          </Link>
        </Button>
        <div className="flex min-w-0 grow basis-[14rem] items-center gap-2">
          <span className="font-display text-xs font-bold uppercase tracking-[0.2em] text-accent">
            {t('title')}
          </span>
          <h1 className="truncate font-display text-xl font-bold uppercase tracking-wide text-fg">
            {strategy.title}
          </h1>
          <SideBadge side={strategy.side} />
          <span className="hidden truncate text-xs text-fg-2 md:inline">{mapName}</span>
        </div>
        {document.branches.length > 0 ? (
          <>
            <label htmlFor={lineId} className="sr-only">
              {tb('branches.label')}
            </label>
            <NativeSelect
              id={lineId}
              className="h-8 w-auto max-w-44 text-sm"
              value={branchId ?? ''}
              onChange={(event) => {
                const state = api.getState();
                state.setBranch(event.target.value || null);
              }}
            >
              <option value="">{tb('branches.main')}</option>
              {document.branches.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </NativeSelect>
          </>
        ) : null}
        <LevelSwitch />
        <Button
          size="sm"
          variant="ghost"
          onClick={toggleFullscreen}
          aria-label={fullscreen ? t('exitFullscreen') : t('fullscreen')}
          title={`${fullscreen ? t('exitFullscreen') : t('fullscreen')} (F)`}
        >
          {fullscreen ? <Minimize aria-hidden /> : <Maximize aria-hidden />}
        </Button>
      </header>

      <main className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1fr)_24rem] lg:grid-rows-1">
        <div className="min-h-[45dvh] min-w-0 lg:min-h-0">
          <BoardStage
            map={map}
            locale={locale}
            interactive={false}
            ariaLabel={tb('canvasLabel', { map: mapName })}
            textPlaceholder=""
            onLimit={() => undefined}
          />
        </div>
        <aside
          aria-label={t('phaseNotes')}
          className="max-h-[45dvh] overflow-y-auto border-t border-line bg-bg-2 p-5 lg:max-h-none lg:border-l lg:border-t-0"
        >
          <p className="font-mono text-xs text-fg-2">
            {t('phaseOf', { current: shown + 1, total: count })}
          </p>
          <h2
            aria-live="polite"
            className="mt-1 font-display text-3xl font-bold uppercase tracking-wide text-fg lg:text-4xl"
          >
            {phase?.name}
          </h2>
          {phase?.notes ? (
            <p className="mt-4 whitespace-pre-line text-base leading-relaxed text-fg lg:text-lg">
              {phase.notes}
            </p>
          ) : (
            <p className="mt-4 text-sm text-fg-3">{t('noNotes')}</p>
          )}
          <ol aria-label={t('steps')} className="mt-6 grid gap-1 border-t border-line pt-4">
            {track.phases.map((item, index) => (
              <li key={item.id}>
                <button
                  type="button"
                  aria-current={index === shown ? 'step' : undefined}
                  onClick={() => api.getState().setPhase(index)}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                    index === shown
                      ? 'bg-accent/15 text-fg'
                      : 'text-fg-2 hover:bg-raised hover:text-fg',
                  )}
                >
                  <span
                    className={cn(
                      'font-mono text-xs',
                      index === shown ? 'text-accent' : 'text-fg-3',
                    )}
                  >
                    {index + 1}
                  </span>{' '}
                  <span className="truncate">{item.name}</span>
                </button>
              </li>
            ))}
          </ol>
        </aside>
      </main>

      <footer className="flex flex-wrap items-center justify-center gap-2 border-t border-line bg-bg-2 px-3 py-2">
        <Button
          variant="ghost"
          aria-label={t('previous')}
          disabled={shown === 0 && !playback}
          onClick={() => {
            const state = api.getState();
            if (state.playback) controls.stop();
            else state.setPhase(state.phaseIndex - 1);
          }}
        >
          <ChevronLeft aria-hidden />
          <span className="hidden sm:inline">{t('previous')}</span>
        </Button>
        <Button
          variant={playback ? 'primary' : 'secondary'}
          aria-label={playback ? t('stop') : t('playAll')}
          disabled={count < 2}
          onClick={() => (playback ? controls.stop() : controls.play())}
        >
          {playback ? <Square aria-hidden /> : <Play aria-hidden />}
          <span className="hidden sm:inline">{playback ? t('stop') : t('playAll')}</span>
        </Button>
        <Button
          variant="primary"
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
          <span className="hidden sm:inline">{t('next')}</span>
          <ChevronRight aria-hidden />
        </Button>
        <p className="hidden w-full text-center text-xs text-fg-3 lg:block">{t('keyboardHint')}</p>
      </footer>
    </div>
  );
}
