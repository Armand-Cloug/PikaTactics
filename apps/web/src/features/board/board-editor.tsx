'use client';

import {
  duplicateElements,
  isEditableLayer,
  removeElements,
  resolveScene,
  translateAtPhase,
  DOCUMENT_LIMITS,
  type BoardDocument,
} from '@pika-tactics/tactical-engine';
import type { Locale } from '@pika-tactics/types';
import {
  Badge,
  Button,
  Callout,
  Dialog,
  DialogContent,
  Kbd,
  SideBadge,
  Tooltip,
  cn,
} from '@pika-tactics/ui';
import {
  ArrowLeft,
  Bomb,
  CircleDashed,
  CircleUser,
  Cloud,
  Eraser,
  FileText,
  Flame,
  Hand,
  History,
  Keyboard,
  LassoSelect,
  MapPin,
  MousePointer2,
  MoveUpRight,
  PenLine,
  Presentation,
  Redo2,
  Save,
  Scan,
  Send,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
  type LucideIcon,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { Link, useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type { MapDetail, StrategyDetail } from '@/lib/api-types';
import { CommentsPanel } from '../comments/comments-panel';
import { ConnectionStatus, PeersBar } from '../collab/presence-ui';
import { SessionContext, useSession } from '../collab/session-context';
import { useBoardSession } from '../collab/use-board-session';
import { DetailsDialog, type DetailsInput } from './details-dialog';
import { LineupPickerDialog } from './lineup-picker';
import {
  BranchPanel,
  ElementsPanel,
  InspectorPanel,
  LayersPanel,
  PhasePanel,
  ToolOptionsPanel,
} from './panels';
import { TimelineBar } from './timeline-bar';
import { usePlayback } from './use-playback';
import { VersionsDialog } from './versions-dialog';
import { LevelSwitch, mapLevels } from './level-switch';
import {
  BoardStoreContext,
  TOOLS,
  TOOL_SHORTCUTS,
  ZOOM,
  createBoardStore,
  useBoard,
  useBoardApi,
  type Tool,
} from './store';

const BoardStage = dynamic(() => import('./board-stage'), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse bg-bg-2" />,
});

const TOOL_ICONS: Record<Tool, LucideIcon> = {
  select: MousePointer2,
  lasso: LassoSelect,
  pan: Hand,
  player: CircleUser,
  object: Bomb,
  grenade: Cloud,
  draw: PenLine,
  arrow: MoveUpRight,
  text: Type,
  zone: CircleDashed,
  eraser: Eraser,
};
const READ_ONLY_TOOLS: readonly Tool[] = ['select', 'pan'];

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

export function BoardEditor({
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
  /** URL WebSocket du service collaboratif (null : même origine). */
  collabUrl: string | null;
}) {
  const router = useRouter();
  const [store] = useState(() =>
    createBoardStore({
      document,
      revision: strategy.revision,
      readOnly: !strategy.permissions.edit,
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
  const sessionRef = useBoardSession({
    store,
    url: collabUrl,
    strategyId: strategy.id,
    epoch: strategy.collabEpoch,
    mode: 'edit',
    // Document remplacé (restauration…) : la page recharge la nouvelle époque.
    onStale: () => router.refresh(),
    onMeta: () => {
      void apiFetch<StrategyDetail>(`/api/v1/strategies/${strategy.id}`)
        .then((detail) =>
          store.getState().setMeta(
            {
              title: detail.title,
              side: detail.side,
              status: detail.status,
              description: detail.description,
              tags: detail.tags,
            },
            detail.permissions.edit,
          ),
        )
        .catch(() => undefined);
    },
  });
  return (
    <BoardStoreContext.Provider value={store}>
      <SessionContext.Provider value={sessionRef}>
        <EditorLayout strategy={strategy} map={map} mapName={mapName} locale={locale} />
      </SessionContext.Provider>
    </BoardStoreContext.Provider>
  );
}

function EditorLayout({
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
  const t = useTranslations('board');
  const tc = useTranslations('common');
  const ts = useTranslations('strategies');
  const toMessage = useErrorMessage();
  const router = useRouter();
  const api = useBoardApi();
  const sessionRef = useSession();
  const playback = usePlayback();
  const meta = useBoard((state) => state.meta);
  const readOnly = useBoard((state) => state.readOnly);
  const tool = useBoard((state) => state.tool);
  const pending = useBoard((state) => state.pending);
  const canUndo = useBoard((state) => state.canUndo);
  const canRedo = useBoard((state) => state.canRedo);
  const zoom = useBoard((state) => state.view.zoom);
  const showCallouts = useBoard((state) => state.showCallouts);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [lineupsOpen, setLineupsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [flushing, setFlushing] = useState(false);
  const leaving = useRef(false);
  const url = `/api/v1/strategies/${strategy.id}`;

  /**
   * Enregistrement immédiat (bouton, Ctrl+S) : le service collaboratif
   * enregistre sans attendre ; false si tout n'a pas pu l'être.
   */
  async function flush(): Promise<boolean> {
    const current = sessionRef.current;
    if (!current || api.getState().readOnly) return true;
    setFlushing(true);
    const saved = await current.flush();
    setFlushing(false);
    if (!saved) setError(t('collab.notSaved'));
    return saved;
  }

  /** Le Briefing suit le document en direct : enregistrer reste plus sûr. */
  async function openBriefing() {
    await flush();
    leaving.current = true;
    router.push(`/briefing/${strategy.id}`);
  }

  async function patchMeta(changes: Partial<DetailsInput> & { status?: 'DRAFT' | 'PUBLISHED' }) {
    try {
      // Métadonnées hors document collaboratif : sans contrôle de révision.
      const result = await apiFetch<StrategyDetail>(url, { method: 'PATCH', json: changes });
      api.getState().setMeta(
        {
          title: result.title,
          side: result.side,
          status: result.status,
          description: result.description,
          tags: result.tags,
        },
        result.permissions.edit,
      );
      sessionRef.current?.notify('meta');
      return null;
    } catch (caught) {
      return toMessage(caught);
    }
  }

  async function togglePublish() {
    setPublishing(true);
    const message = await patchMeta({
      status: meta.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED',
    });
    setPublishing(false);
    if (message) setError(message);
  }

  async function deleteStrategy() {
    try {
      await apiFetch(url, { method: 'DELETE' });
      leaving.current = true;
      router.push('/playbook');
      router.refresh();
      return null;
    } catch (caught) {
      return toMessage(caught);
    }
  }

  // Avertissement à la fermeture de l'onglet si des modifications sont en attente.
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (leaving.current) return;
      // Modifications pas encore enregistrées en base (hors ligne…).
      if (api.getState().pending) event.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [api]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const state = api.getState();
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (mod && key === 's') {
        event.preventDefault();
        void flush();
        return;
      }
      if (isTypingTarget(event.target) || globalThis.document.querySelector('[role="dialog"]')) {
        return;
      }
      if (mod && key === 'z') {
        event.preventDefault();
        if (event.shiftKey) state.redo();
        else state.undo();
        return;
      }
      if (mod && key === 'y') {
        event.preventDefault();
        state.redo();
        return;
      }
      const document = state.document;
      const editableSelection = state.selection.filter((id) => {
        const element = document.elements.find((item) => item.id === id);
        return element ? isEditableLayer(document, element.layerId) : false;
      });
      if (mod && key === 'a') {
        // Tout sélectionner : éléments affichés (phase, ligne, étage) des calques modifiables.
        event.preventDefault();
        const ids = resolveScene(document, state.phaseIndex, state.branchId)
          .filter(
            (element) =>
              !element.hidden &&
              element.level === state.level &&
              isEditableLayer(document, element.layerId),
          )
          .map((element) => element.id);
        state.select(ids);
        return;
      }
      if (mod && key === 'd') {
        event.preventDefault();
        if (state.readOnly || editableSelection.length === 0) return;
        if (document.elements.length >= DOCUMENT_LIMITS.elements) {
          setNotice(t('limitReached', { max: DOCUMENT_LIMITS.elements }));
          return;
        }
        const result = duplicateElements(document, editableSelection);
        state.apply(result.document, result.ids);
        return;
      }
      if (mod || event.altKey) return;
      if (key === 'pageup' || key === 'pagedown') {
        event.preventDefault();
        const shown = state.playback ? state.playback.toIndex : state.phaseIndex;
        state.setPhase(shown + (key === 'pageup' ? -1 : 1));
        return;
      }
      if (key === 'k') {
        event.preventDefault();
        if (state.playback) playback.stop();
        else playback.play();
        return;
      }
      if ((key === 'delete' || key === 'backspace') && editableSelection.length > 0) {
        event.preventDefault();
        state.apply(removeElements(document, editableSelection), []);
        return;
      }
      const arrows: Record<string, [number, number]> = {
        arrowup: [0, -1],
        arrowdown: [0, 1],
        arrowleft: [-1, 0],
        arrowright: [1, 0],
      };
      const arrow = arrows[key];
      if (arrow && editableSelection.length > 0 && !state.readOnly) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        state.apply(
          translateAtPhase(
            document,
            state.phaseIndex,
            editableSelection,
            arrow[0] * step,
            arrow[1] * step,
            state.branchId,
          ),
        );
        return;
      }
      if (key === 'escape') {
        state.select([]);
        state.setTool('select');
        return;
      }
      if (key === '+' || key === '=') state.setView({ zoom: state.view.zoom * 1.2 });
      else if (key === '-') state.setView({ zoom: state.view.zoom / 1.2 });
      else if (key === '0') state.setView({ zoom: 1, x: 0, y: 0 });
      const match = TOOLS.find((candidate) => TOOL_SHORTCUTS[candidate].toLowerCase() === key);
      if (match && (!state.readOnly || READ_ONLY_TOOLS.includes(match))) state.setTool(match);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // flush lit l'état à l'exécution via api.getState().
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, t, playback]);

  const availableTools = readOnly ? READ_ONLY_TOOLS : TOOLS;
  const setTool = (next: Tool) => api.getState().setTool(next);

  return (
    <div className="flex flex-col lg:h-[calc(100dvh-3.5rem)]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-bg-2 px-3 py-2">
        <Button asChild variant="ghost" size="sm">
          <Link href="/playbook">
            <ArrowLeft aria-hidden />
            <span className="sr-only sm:not-sr-only">{t('backToPlaybook')}</span>
          </Link>
        </Button>
        <div className="flex min-w-0 grow basis-[16rem] items-center gap-2">
          <h1 className="truncate font-display text-xl font-bold uppercase tracking-wide text-fg">
            {meta.title}
          </h1>
          <SideBadge side={meta.side} />
          <Badge tone={meta.status === 'PUBLISHED' ? 'success' : 'neutral'}>
            {ts(`status.${meta.status}`)}
          </Badge>
          <span className="hidden truncate text-xs text-fg-2 md:inline">
            {mapName}
            {strategy.scope.type === 'team' ? ` · ${strategy.scope.name}` : ` · ${ts('personal')}`}
          </span>
        </div>
        <PeersBar />
        <ConnectionStatus />
        <div className="flex flex-wrap items-center gap-1">
          {readOnly ? null : (
            <>
              <IconButton
                label={t('undo')}
                shortcut="Ctrl+Z"
                disabled={!canUndo}
                onClick={() => api.getState().undo()}
              >
                <Undo2 aria-hidden />
              </IconButton>
              <IconButton
                label={t('redo')}
                shortcut="Ctrl+Y"
                disabled={!canRedo}
                onClick={() => api.getState().redo()}
              >
                <Redo2 aria-hidden />
              </IconButton>
              <span className="mx-1 h-5 w-px bg-line" aria-hidden />
            </>
          )}
          <IconButton
            label={t('zoomOut')}
            shortcut="−"
            disabled={zoom <= ZOOM.min}
            onClick={() => api.getState().setView({ zoom: zoom / 1.2 })}
          >
            <ZoomOut aria-hidden />
          </IconButton>
          <span className="w-12 text-center font-mono text-xs text-fg-2" aria-live="polite">
            {Math.round(zoom * 100)}%
          </span>
          <IconButton
            label={t('zoomIn')}
            shortcut="+"
            disabled={zoom >= ZOOM.max}
            onClick={() => api.getState().setView({ zoom: zoom * 1.2 })}
          >
            <ZoomIn aria-hidden />
          </IconButton>
          <IconButton
            label={t('zoomFit')}
            shortcut="0"
            onClick={() => api.getState().setView({ zoom: 1, x: 0, y: 0 })}
          >
            <Scan aria-hidden />
          </IconButton>
          <IconButton
            label={t('callouts')}
            pressed={showCallouts}
            onClick={() => api.getState().toggleCallouts()}
          >
            <MapPin aria-hidden />
          </IconButton>
          <IconButton label={t('shortcuts')} onClick={() => setShortcutsOpen(true)}>
            <Keyboard aria-hidden />
          </IconButton>
          <span className="mx-1 h-5 w-px bg-line" aria-hidden />
          {readOnly ? null : (
            <Button size="sm" variant="ghost" onClick={() => setLineupsOpen(true)}>
              <Flame aria-hidden />
              <span className="sr-only xl:not-sr-only">{t('lineups.open')}</span>
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setDetailsOpen(true)}>
            <FileText aria-hidden />
            <span className="sr-only xl:not-sr-only">{t('details')}</span>
          </Button>
          {strategy.permissions.versions ? (
            <Button size="sm" variant="ghost" onClick={() => setVersionsOpen(true)}>
              <History aria-hidden />
              <span className="sr-only xl:not-sr-only">{t('versions.title')}</span>
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" onClick={() => void openBriefing()}>
            <Presentation aria-hidden />
            <span className="sr-only xl:not-sr-only">{t('briefing')}</span>
          </Button>
          {strategy.permissions.publish ? (
            <Button
              size="sm"
              variant="outline"
              loading={publishing}
              onClick={() => void togglePublish()}
            >
              <Send aria-hidden />
              <span className="sr-only xl:not-sr-only">
                {meta.status === 'PUBLISHED' ? t('unpublish') : t('publish')}
              </span>
            </Button>
          ) : null}
          {readOnly ? null : (
            <Button
              size="sm"
              variant="primary"
              loading={flushing}
              disabled={!pending}
              onClick={() => void flush()}
            >
              <Save aria-hidden />
              {t('save')}
            </Button>
          )}
        </div>
      </div>

      {readOnly ? (
        <Callout tone="info" className="rounded-none border-x-0 border-t-0">
          {t('readOnly')}
        </Callout>
      ) : null}
      {map.kind === 'fictional' ? (
        <p className="border-b border-line bg-bg px-4 py-1.5 text-xs text-fg-2">
          {t('fictionalNotice')}
        </p>
      ) : null}
      {error || notice ? (
        <Callout
          tone={error ? 'danger' : 'warning'}
          role="alert"
          className="rounded-none border-x-0 border-t-0"
        >
          {error ?? notice}
        </Callout>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="flex min-w-0 flex-col lg:min-h-0 lg:flex-1">
          <div className="flex h-[min(calc(100vw+0.5rem),75dvh)] min-h-80 sm:h-[70dvh] lg:h-auto lg:min-h-0 lg:flex-1">
            <div
              role="toolbar"
              aria-label={t('tools.label')}
              aria-orientation="vertical"
              className="flex w-12 shrink-0 flex-col items-center gap-1 border-r border-line bg-bg-2 py-2"
            >
              {availableTools.map((candidate) => {
                const Icon = TOOL_ICONS[candidate];
                const active = tool === candidate;
                return (
                  <Tooltip
                    key={candidate}
                    side="right"
                    content={
                      <span className="flex items-center gap-2">
                        {t(`tools.${candidate}`)} <Kbd>{TOOL_SHORTCUTS[candidate]}</Kbd>
                      </span>
                    }
                  >
                    <button
                      type="button"
                      aria-label={`${t(`tools.${candidate}`)} (${TOOL_SHORTCUTS[candidate]})`}
                      aria-pressed={active}
                      onClick={() => setTool(candidate)}
                      className={cn(
                        'grid size-9 place-items-center rounded-md border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&_svg]:size-[18px]',
                        active
                          ? 'border-accent bg-accent/15 text-accent'
                          : 'border-transparent text-fg-2 hover:bg-raised hover:text-fg',
                      )}
                    >
                      <Icon aria-hidden />
                    </button>
                  </Tooltip>
                );
              })}
            </div>
            <div className="relative min-w-0 flex-1">
              <LevelSwitch className="absolute left-2 top-2 z-10 rounded-md border border-line bg-bg-2/90 p-1 backdrop-blur" />
              <BoardStage
                map={map}
                locale={locale}
                ariaLabel={t('canvasLabel', { map: mapName })}
                textPlaceholder={t('textPrompt')}
                onLimit={() => setNotice(t('limitReached', { max: DOCUMENT_LIMITS.elements }))}
              />
            </div>
          </div>
          <TimelineBar controls={playback} />
        </div>
        <aside
          aria-label={t('inspector')}
          className="border-t border-line bg-bg-2 lg:w-80 lg:shrink-0 lg:overflow-y-auto lg:border-l lg:border-t-0"
        >
          <ToolOptionsPanel />
          <InspectorPanel />
          <CommentsPanel strategyId={strategy.id} />
          <BranchPanel />
          <PhasePanel />
          <LayersPanel />
          <ElementsPanel />
        </aside>
      </div>

      <Dialog open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
        <DialogContent title={t('shortcuts')} closeLabel={tc('close')}>
          <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-sm">
            {[
              ['Ctrl+Z', t('shortcutList.undo')],
              ['Ctrl+Y / Ctrl+Maj+Z', t('shortcutList.redo')],
              ['Ctrl+S', t('shortcutList.save')],
              ['Suppr', t('shortcutList.delete')],
              ['Ctrl+D', t('shortcutList.duplicate')],
              ['Ctrl+A', t('shortcutList.selectAll')],
              ['← ↑ → ↓', t('shortcutList.nudge')],
              ['Page ↑ / Page ↓', t('shortcutList.phases')],
              ['K', t('shortcutList.play')],
              ['Échap / Esc', t('shortcutList.escape')],
              ['Espace / Space', t('tools.pan')],
              ...TOOLS.map((candidate) => [TOOL_SHORTCUTS[candidate], t(`tools.${candidate}`)]),
            ].map(([keys, label]) => (
              <div key={`${keys}-${label}`} className="contents">
                <dt>
                  <Kbd>{keys}</Kbd>
                </dt>
                <dd className="text-fg-2">{label}</dd>
              </div>
            ))}
          </dl>
        </DialogContent>
      </Dialog>

      <VersionsDialog
        open={versionsOpen}
        onOpenChange={setVersionsOpen}
        strategyId={strategy.id}
        canEdit={!readOnly}
        flush={flush}
        onRestored={() => {
          leaving.current = true;
          router.refresh();
        }}
      />
      <LineupPickerDialog
        strategy={strategy}
        open={lineupsOpen}
        onClose={() => setLineupsOpen(false)}
      />
      <DetailsDialog
        key={`${meta.title}-${meta.side}-${meta.tags.join()}-${detailsOpen}`}
        open={detailsOpen}
        onOpenChange={setDetailsOpen}
        meta={meta}
        readOnly={readOnly}
        canDelete={strategy.permissions.delete}
        onSubmit={(input) => patchMeta(input)}
        onDelete={deleteStrategy}
        budgets={{ strategyId: strategy.id, scope: strategy.scope }}
      />
    </div>
  );
}

function IconButton({
  label,
  shortcut,
  onClick,
  disabled,
  pressed,
  children,
}: {
  label: string;
  shortcut?: string;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  children: ReactNode;
}) {
  return (
    <Tooltip
      content={
        shortcut ? (
          <span className="flex items-center gap-2">
            {label} <Kbd>{shortcut}</Kbd>
          </span>
        ) : (
          label
        )
      }
      side="bottom"
    >
      <Button
        size="icon"
        variant="ghost"
        className={cn('size-8', pressed && 'text-accent')}
        aria-label={label}
        aria-pressed={pressed}
        disabled={disabled}
        onClick={onClick}
      >
        {children}
      </Button>
    </Tooltip>
  );
}
