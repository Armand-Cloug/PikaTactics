'use client';

import { getTrack, resolveScene, type BoardDocument } from '@pika-tactics/tactical-engine';
import type { Locale } from '@pika-tactics/types';
import { Button, NativeSelect, SideBadge, cn } from '@pika-tactics/ui';
import {
  ChevronLeft,
  ChevronRight,
  Maximize,
  Minimize,
  Play,
  Radio,
  Square,
  UserRoundCheck,
  X,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useRouter } from '@/i18n/navigation';
import type { MapDetail, StrategyDetail } from '@/lib/api-types';
import {
  BoardStoreContext,
  createBoardStore,
  selectDocument,
  useBoard,
  useBoardApi,
  useTrack,
  type BoardState,
  type Peer,
} from '../board/store';
import { ConnectionStatus, PeersBar } from '../collab/presence-ui';
import { SessionContext, useSession } from '../collab/session-context';
import { useBoardSession } from '../collab/use-board-session';
import { LevelSwitch, mapLevels } from '../board/level-switch';
import { usePlayback } from '../board/use-playback';
import { LineupQuickView, useLinkedLineup } from '../lineups/lineup-quick-view';

const BoardStage = dynamic(() => import('../board/board-stage'), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse bg-bg-2" />,
});

function toggleFullscreen() {
  if (globalThis.document.fullscreenElement) void globalThis.document.exitFullscreen();
  else void globalThis.document.documentElement.requestFullscreen?.().catch(() => undefined);
}

/** Présentateur actif : le plus récent à avoir pris la main. */
function pickPresenter(peers: Peer[]): Peer | null {
  let found: Peer | null = null;
  for (const peer of peers) {
    if (peer.presenting && (!found?.presenting || peer.presenting.since > found.presenting.since)) {
      found = peer;
    }
  }
  return found;
}

/** Vue publiée par le présentateur : phase affichée (ou cible de la transition). */
function presentedView(state: BoardState) {
  return {
    phase: state.playback ? state.playback.toIndex : state.phaseIndex,
    branch: state.branchId,
    level: state.level,
    playing: Boolean(state.playback),
  };
}

/**
 * Briefing Mode : présentation plein écran et en lecture seule d'une
 * stratégie, phase par phase, sur le document en direct (v0.4). Un éditeur
 * peut présenter : les autres participants suivent sa phase (transition
 * animée comprise) et peuvent reprendre la main à tout moment. « Suivante » joue la transition animée vers la
 * phase suivante ; notes de phase en grand ; navigation au clavier (flèches,
 * Page ↑/↓, Espace) compatible avec les télécommandes de présentation.
 */
export function BriefingView({
  strategy,
  document,
  map,
  mapName,
  locale,
  collabUrl,
}: {
  strategy: StrategyDetail;
  document: BoardDocument;
  map: MapDetail;
  mapName: string;
  locale: Locale;
  collabUrl: string | null;
}) {
  const router = useRouter();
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
  // Lecture seule imposée par le serveur en mode Briefing, même pour un éditeur.
  const sessionRef = useBoardSession({
    store,
    url: collabUrl,
    strategyId: strategy.id,
    epoch: strategy.collabEpoch,
    mode: 'briefing',
    onStale: () => router.refresh(),
  });
  return (
    <BoardStoreContext.Provider value={store}>
      <SessionContext.Provider value={sessionRef}>
        <Briefing strategy={strategy} map={map} mapName={mapName} locale={locale} />
      </SessionContext.Provider>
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
  const sessionRef = useSession();
  const peers = useBoard((state) => state.peers);
  const title = useBoard((state) => state.meta.title);
  const canPresent = strategy.permissions.edit;
  const [presenting, setPresenting] = useState(false);
  const [following, setFollowing] = useState(true);
  const [startedAt, setStartedAt] = useState(0);
  const presenter = useMemo(() => pickPresenter(peers), [peers]);
  // Un autre éditeur qui commence après nous prend la main.
  const handedOver = Boolean(
    presenting && presenter?.presenting && presenter.presenting.since > startedAt,
  );
  const active = presenting && !handedOver;
  const target = !active && following && presenter?.presenting ? presenter.presenting : null;
  const audience = peers.filter((peer) => peer.mode === 'briefing').length;
  /** Suivi en cours (lu par les raccourcis clavier). */
  const followingRef = useRef(false);
  useEffect(() => {
    followingRef.current = target !== null;
  });
  /** Navigation manuelle d'un participant : il cesse de suivre. */
  const takeOver = () => {
    if (followingRef.current) setFollowing(false);
  };

  // Présentateur : chaque changement de phase, de ligne ou d'étage est publié.
  useEffect(() => {
    if (!active) {
      sessionRef.current?.present(null);
      return;
    }
    sessionRef.current?.present(presentedView(api.getState()));
    return api.subscribe((state, previous) => {
      if (
        state.phaseIndex !== previous.phaseIndex ||
        state.branchId !== previous.branchId ||
        state.level !== previous.level ||
        Boolean(state.playback) !== Boolean(previous.playback) ||
        state.playback?.toIndex !== previous.playback?.toIndex
      ) {
        sessionRef.current?.present(presentedView(state));
      }
    });
  }, [active, api, sessionRef]);

  // Participant : suit la phase du présentateur (transition animée d'une
  // phase à la suivante, saut direct sinon).
  const targetPhase = target?.phase;
  const targetBranch = target?.branch;
  const targetLevel = target?.level;
  const targetPlaying = target?.playing;
  useEffect(() => {
    if (targetPhase === undefined || targetBranch === undefined || !targetLevel) return;
    const state = api.getState();
    if (state.branchId !== targetBranch) state.setBranch(targetBranch);
    if (state.level !== targetLevel) state.setLevel(targetLevel);
    const current = api.getState();
    const visible = current.playback ? current.playback.toIndex : current.phaseIndex;
    if (visible === targetPhase) return;
    if (targetPlaying && !current.playback && targetPhase === current.phaseIndex + 1) {
      controls.play({ until: targetPhase });
    } else {
      if (current.playback) controls.stop();
      current.setPhase(targetPhase);
    }
  }, [api, controls, targetPhase, targetBranch, targetLevel, targetPlaying]);

  useEffect(() => {
    const sync = () => setFullscreen(Boolean(globalThis.document.fullscreenElement));
    globalThis.document.addEventListener('fullscreenchange', sync);
    return () => globalThis.document.removeEventListener('fullscreenchange', sync);
  }, []);

  useEffect(() => {
    const next = () => {
      takeOver();
      const state = api.getState();
      if (state.playback) {
        // Transition en cours : on l'achève immédiatement.
        const target = state.playback.toIndex;
        controls.stop();
        state.setPhase(target);
        return;
      }
      const total = getTrack(state.document, state.branchId).phases.length;
      if (state.phaseIndex < total - 1) controls.play({ until: state.phaseIndex + 1 });
    };
    const previous = () => {
      takeOver();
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
        takeOver();
        state.setPhase(0);
      } else if (key === 'End') {
        event.preventDefault();
        takeOver();
        state.setPhase(getTrack(state.document, state.branchId).phases.length - 1);
      } else if (key === 'k' || key === 'K' || key === 'p' || key === 'P') {
        event.preventDefault();
        takeOver();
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
            {title}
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
                takeOver();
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
        <PeersBar />
        <ConnectionStatus />
        {canPresent ? (
          <Button
            size="sm"
            variant={active ? 'primary' : 'outline'}
            aria-pressed={active}
            onClick={() => {
              if (active) {
                setPresenting(false);
              } else {
                setStartedAt(Date.now());
                setPresenting(true);
              }
            }}
          >
            <Radio aria-hidden />
            {active ? t('stopPresenting') : t('present')}
          </Button>
        ) : null}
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

      {active ? (
        <p
          role="status"
          className="flex items-center justify-center gap-2 border-b border-line bg-accent/10 px-3 py-1.5 text-sm text-fg"
        >
          <Radio className="size-4 text-accent" aria-hidden />
          {t('presentingNotice', { count: audience })}
        </p>
      ) : presenter?.presenting ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-line bg-bg-2 px-3 py-1.5 text-sm text-fg"
        >
          <span className="flex items-center gap-2">
            <span
              aria-hidden
              className="size-2.5 rounded-full"
              style={{ backgroundColor: presenter.user.color }}
            />
            {following
              ? t('followingNotice', { name: presenter.user.name })
              : t('presenterNotice', { name: presenter.user.name })}
          </span>
          <Button
            size="sm"
            variant="ghost"
            className="h-7"
            onClick={() => setFollowing(!following)}
          >
            <UserRoundCheck aria-hidden />
            {following ? t('unfollow') : t('follow')}
          </Button>
        </div>
      ) : null}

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
          <PhaseLineups document={document} phaseIndex={shown} branchId={branchId} />
          <ol aria-label={t('steps')} className="mt-6 grid gap-1 border-t border-line pt-4">
            {track.phases.map((item, index) => (
              <li key={item.id}>
                <button
                  type="button"
                  aria-current={index === shown ? 'step' : undefined}
                  onClick={() => {
                    takeOver();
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
            takeOver();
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
          onClick={() => {
            takeOver();
            if (playback) controls.stop();
            else controls.play();
          }}
        >
          {playback ? <Square aria-hidden /> : <Play aria-hidden />}
          <span className="hidden sm:inline">{playback ? t('stop') : t('playAll')}</span>
        </Button>
        <Button
          variant="primary"
          aria-label={t('next')}
          disabled={shown >= count - 1 && !playback}
          onClick={() => {
            takeOver();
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

/** Grenades liées à une lineup, visibles à la phase affichée (consultation sans quitter le Briefing). */
function PhaseLineups({
  document,
  phaseIndex,
  branchId,
}: {
  document: BoardDocument;
  phaseIndex: number;
  branchId: string | null;
}) {
  const t = useTranslations('briefing.lineups');
  const [opened, setOpened] = useState<string | null>(null);
  const ids = useMemo(
    () => [
      ...new Set(
        resolveScene(document, phaseIndex, branchId).flatMap((element) =>
          element.type === 'grenade' && element.lineupId && !element.hidden
            ? [element.lineupId]
            : [],
        ),
      ),
    ],
    [document, phaseIndex, branchId],
  );
  if (ids.length === 0) return null;
  return (
    <section aria-label={t('title')} className="mt-6 border-t border-line pt-4">
      <h3 className="eyebrow mb-2">{t('title')}</h3>
      <ul className="grid gap-1">
        {ids.map((id) => (
          <li key={id}>
            <PhaseLineupButton id={id} onOpen={() => setOpened(id)} />
          </li>
        ))}
      </ul>
      <LineupQuickView id={opened} onClose={() => setOpened(null)} />
    </section>
  );
}

function PhaseLineupButton({ id, onOpen }: { id: string; onOpen: () => void }) {
  const t = useTranslations('briefing.lineups');
  const tl = useTranslations('lineups');
  const { lineup, loading } = useLinkedLineup(id);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <span className="font-mono text-xs text-accent">
        {lineup ? tl(`grenade.${lineup.grenade}`) : '—'}
      </span>
      <span className="truncate">{loading ? '…' : (lineup?.title ?? t('unavailable'))}</span>
    </button>
  );
}
