'use client';

import {
  canRedo,
  canUndo,
  commit,
  createHistory,
  getTrack,
  redo,
  undo,
  type BoardColor,
  type BoardDocument,
  type GrenadeKind,
  type History,
  type MapLevel,
  type ObjectKind,
  type Side,
  type Track,
} from '@pika-tactics/tactical-engine';
import { createContext, useContext, useMemo } from 'react';
import { createStore, useStore, type StoreApi } from 'zustand';

export const TOOLS = [
  'select',
  'lasso',
  'pan',
  'player',
  'object',
  'grenade',
  'draw',
  'arrow',
  'text',
  'zone',
  'eraser',
] as const;
export type Tool = (typeof TOOLS)[number];

export const TOOL_SHORTCUTS: Record<Tool, string> = {
  select: 'V',
  lasso: 'L',
  pan: 'H',
  player: 'P',
  object: 'O',
  grenade: 'G',
  draw: 'D',
  arrow: 'A',
  text: 'T',
  zone: 'Z',
  eraser: 'E',
};

export const ZOOM = { min: 0.5, max: 8 } as const;

export interface ToolOptions {
  side: Side;
  color: BoardColor;
  objectKind: ObjectKind;
  grenadeKind: GrenadeKind;
  width: number;
  dashed: boolean;
  arrowHead: boolean;
  textSize: number;
}

export interface StrategyMeta {
  title: string;
  side: Side;
  status: 'DRAFT' | 'PUBLISHED';
  description: string | null;
  tags: string[];
}

export type SaveState = 'idle' | 'saving' | 'error' | 'conflict';

export interface BoardState {
  history: History;
  /** Dernier document confirmé par l'API (comparaison par référence). */
  saved: BoardDocument;
  revision: number;
  saveState: SaveState;
  lastSavedAt: number | null;
  meta: StrategyMeta;
  readOnly: boolean;
  tool: Tool;
  options: ToolOptions;
  activeLayerId: string;
  selection: string[];
  view: { zoom: number; x: number; y: number };
  showCallouts: boolean;
  /** Variante affichée (null : ligne principale). */
  branchId: string | null;
  /** Phase affichée et éditée (index dans la piste de la variante). */
  phaseIndex: number;
  /** Étage affiché. */
  level: MapLevel;
  /** Étages disponibles sur la carte (`main` au moins). */
  levels: MapLevel[];
  /** Lecture en cours : transition vers `toIndex`, avancement 0–1. */
  playback: { toIndex: number; progress: number } | null;

  apply(next: BoardDocument, selection?: string[]): void;
  setPhase(index: number): void;
  setBranch(id: string | null): void;
  setLevel(level: MapLevel): void;
  setPlayback(playback: BoardState['playback']): void;
  undo(): void;
  redo(): void;
  setTool(tool: Tool): void;
  setOptions(options: Partial<ToolOptions>): void;
  setActiveLayer(id: string): void;
  select(ids: string[]): void;
  toggleSelection(id: string): void;
  setView(view: Partial<BoardState['view']>): void;
  toggleCallouts(): void;
  markSaving(): void;
  markSaved(document: BoardDocument, revision: number, meta?: Partial<StrategyMeta>): void;
  markError(state: 'error' | 'conflict'): void;
  /** Document remplacé côté serveur (restauration) : historique local repris à zéro. */
  reset(document: BoardDocument, revision: number): void;
}

export interface BoardInit {
  document: BoardDocument;
  revision: number;
  meta: StrategyMeta;
  readOnly: boolean;
  levels?: MapLevel[];
}

function topLayerId(document: BoardDocument): string {
  return document.layers.at(-1)?.id ?? '';
}

export function createBoardStore(init: BoardInit): StoreApi<BoardState> {
  return createStore<BoardState>()((set, get) => ({
    history: createHistory(init.document),
    saved: init.document,
    revision: init.revision,
    saveState: 'idle',
    lastSavedAt: null,
    meta: init.meta,
    readOnly: init.readOnly,
    tool: 'select',
    options: {
      side: init.meta.side,
      color: 'amber',
      objectKind: 'bomb',
      grenadeKind: 'smoke',
      width: 4,
      dashed: false,
      arrowHead: true,
      textSize: 18,
    },
    activeLayerId: topLayerId(init.document),
    selection: [],
    view: { zoom: 1, x: 0, y: 0 },
    showCallouts: true,
    branchId: null,
    phaseIndex: 0,
    level: 'main',
    levels: init.levels?.length ? init.levels : ['main'],
    playback: null,

    setPhase(index) {
      const { history, branchId } = get();
      const count = getTrack(history.present, branchId).phases.length;
      set({ phaseIndex: Math.min(Math.max(0, index), count - 1), playback: null });
    },
    setBranch(id) {
      const { history, phaseIndex } = get();
      const track = getTrack(history.present, id);
      set({
        branchId: track.branch?.id ?? null,
        // Dans une variante, on se place sur sa première phase propre.
        phaseIndex: track.branch ? track.shared : Math.min(phaseIndex, track.phases.length - 1),
        playback: null,
      });
    },
    setLevel(level) {
      set({ level, selection: [] });
    },
    setPlayback(playback) {
      set(
        playback ? { playback, phaseIndex: Math.max(0, playback.toIndex - 1) } : { playback: null },
      );
    },
    apply(next, selection) {
      const { history, readOnly } = get();
      if (readOnly || next === history.present) {
        if (selection) set({ selection });
        return;
      }
      const ids = new Set(next.elements.map((element) => element.id));
      const layerIds = new Set(next.layers.map((layer) => layer.id));
      set((state) => ({
        history: commit(history, next),
        selection: (selection ?? state.selection).filter((id) => ids.has(id)),
        activeLayerId: layerIds.has(state.activeLayerId) ? state.activeLayerId : topLayerId(next),
        ...syncTrack(state, next),
        // Toute modification interrompt la lecture.
        playback: null,
      }));
    },
    undo() {
      const { history } = get();
      if (!canUndo(history)) return;
      const next = undo(history);
      set((state) => syncAfterTimeTravel(state, next));
    },
    redo() {
      const { history } = get();
      if (!canRedo(history)) return;
      const next = redo(history);
      set((state) => syncAfterTimeTravel(state, next));
    },
    setTool(tool) {
      set({ tool });
    },
    setOptions(options) {
      set((state) => ({ options: { ...state.options, ...options } }));
    },
    setActiveLayer(id) {
      set({ activeLayerId: id });
    },
    select(ids) {
      set({ selection: ids });
    },
    toggleSelection(id) {
      set((state) => ({
        selection: state.selection.includes(id)
          ? state.selection.filter((value) => value !== id)
          : [...state.selection, id],
      }));
    },
    setView(view) {
      set((state) => {
        const next = { ...state.view, ...view };
        next.zoom = Math.min(ZOOM.max, Math.max(ZOOM.min, next.zoom));
        return { view: next };
      });
    },
    toggleCallouts() {
      set((state) => ({ showCallouts: !state.showCallouts }));
    },
    markSaving() {
      set({ saveState: 'saving' });
    },
    markSaved(document, revision, meta) {
      set((state) => ({
        saved: document,
        revision,
        saveState: 'idle',
        lastSavedAt: Date.now(),
        meta: meta ? { ...state.meta, ...meta } : state.meta,
      }));
    },
    markError(saveState) {
      set({ saveState });
    },
    reset(document, revision) {
      set({
        history: createHistory(document),
        saved: document,
        revision,
        saveState: 'idle',
        lastSavedAt: Date.now(),
        selection: [],
        branchId: null,
        phaseIndex: 0,
        playback: null,
      });
    },
  }));
}

function syncAfterTimeTravel(state: BoardState, history: History): Partial<BoardState> {
  const ids = new Set(history.present.elements.map((element) => element.id));
  const layerIds = new Set(history.present.layers.map((layer) => layer.id));
  return {
    history,
    selection: state.selection.filter((id) => ids.has(id)),
    activeLayerId: layerIds.has(state.activeLayerId)
      ? state.activeLayerId
      : topLayerId(history.present),
    ...syncTrack(state, history.present),
    playback: null,
  };
}

/** Variante disparue (annulation, suppression) : retour à la ligne principale. */
function syncTrack(state: BoardState, document: BoardDocument) {
  const track = getTrack(document, state.branchId);
  return {
    branchId: track.branch?.id ?? null,
    phaseIndex: Math.min(state.phaseIndex, track.phases.length - 1),
  };
}

export const BoardStoreContext = createContext<StoreApi<BoardState> | null>(null);

export function useBoard<T>(selector: (state: BoardState) => T): T {
  const store = useContext(BoardStoreContext);
  if (!store) throw new Error('BoardStoreContext manquant');
  return useStore(store, selector);
}

export function useBoardApi(): StoreApi<BoardState> {
  const store = useContext(BoardStoreContext);
  if (!store) throw new Error('BoardStoreContext manquant');
  return store;
}

export const selectDocument = (state: BoardState) => state.history.present;

/** Piste affichée (ligne principale ou variante), recalculée si le document change. */
export function useTrack(): Track {
  const document = useBoard(selectDocument);
  const branchId = useBoard((state) => state.branchId);
  return useMemo(() => getTrack(document, branchId), [document, branchId]);
}
export const selectDirty = (state: BoardState) => state.history.present !== state.saved;
