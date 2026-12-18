'use client';

import {
  getTrack,
  type BoardColor,
  type BoardDocument,
  type GrenadeKind,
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

/**
 * Liaison avec le document collaboratif (Yjs) : seule voie d'écriture du
 * document. L'annulation porte sur les modifications locales uniquement.
 */
export interface DocumentBinding {
  write(next: BoardDocument): void;
  undo(): void;
  redo(): void;
}

/** État de la connexion au service collaboratif. */
export type ConnectionState = 'connecting' | 'connected' | 'offline' | 'denied' | 'stale';

export interface PeerView {
  phase: number;
  branch: string | null;
  level: MapLevel;
}

/** Autre participant (présence, identité imposée par le serveur). */
export interface Peer {
  clientId: number;
  user: { id: string; name: string; color: string };
  mode: 'edit' | 'briefing';
  view?: PeerView;
  cursor?: { x: number; y: number; level: MapLevel };
  selection?: string[];
  presenting?: PeerView & { since: number; playing: boolean };
}

export interface CollabState {
  connection: ConnectionState;
  /** Première synchronisation terminée : écriture possible. */
  synced: boolean;
  /** Modifications locales pas encore enregistrées en base. */
  pending: boolean;
  lastStoredAt: number | null;
  canUndo: boolean;
  canRedo: boolean;
  /** Le serveur n'accepte que la lecture (droits ou mode Briefing). */
  serverReadOnly: boolean;
  peers: Peer[];
  /** Incrémenté quand un participant signale des commentaires modifiés. */
  commentsVersion: number;
}

export interface BoardState extends CollabState {
  /** Document courant (état du document collaboratif). */
  document: BoardDocument;
  binding: DocumentBinding | null;
  revision: number;
  meta: StrategyMeta;
  /** Droit d'édition accordé par l'API. */
  canEdit: boolean;
  /** Interface en lecture seule (droit ou décision du serveur). */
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

  /** Modification locale (écrite dans le document collaboratif). */
  apply(next: BoardDocument, selection?: string[]): void;
  /** Document reçu (synchronisation, autre participant, annulation). */
  receive(next: BoardDocument): void;
  bind(binding: DocumentBinding | null): void;
  setCollab(changes: Partial<CollabState> & { revision?: number }): void;
  setMeta(meta: Partial<StrategyMeta>, canEdit?: boolean): void;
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
    document: init.document,
    binding: null,
    revision: init.revision,
    meta: init.meta,
    canEdit: !init.readOnly,
    readOnly: init.readOnly,
    connection: 'connecting',
    synced: false,
    pending: false,
    lastStoredAt: null,
    canUndo: false,
    canRedo: false,
    serverReadOnly: false,
    peers: [],
    commentsVersion: 0,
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
      const { document, branchId } = get();
      const count = getTrack(document, branchId).phases.length;
      set({ phaseIndex: Math.min(Math.max(0, index), count - 1), playback: null });
    },
    setBranch(id) {
      const { document, phaseIndex } = get();
      const track = getTrack(document, id);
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
      const { document, binding } = get();
      if (!canWrite(get()) || next === document) {
        if (selection) set({ selection });
        return;
      }
      // Écrit d'abord dans le document collaboratif (sans liaison :
      // modification purement locale).
      binding?.write(next);
      set((state) => ({
        ...follow(state, next, selection),
        // Toute modification interrompt la lecture.
        playback: null,
      }));
    },
    receive(next) {
      if (next === get().document) return;
      set((state) => {
        const changes = follow(state, next);
        // La lecture continue, sauf si sa phase cible a disparu.
        const phases = getTrack(next, changes.branchId).phases.length;
        return {
          ...changes,
          playback: state.playback && state.playback.toIndex < phases ? state.playback : null,
        };
      });
    },
    bind(binding) {
      set({ binding });
    },
    setCollab(changes) {
      set((state) => {
        const next = { ...state, ...changes };
        return { ...changes, readOnly: !next.canEdit || next.serverReadOnly };
      });
    },
    setMeta(meta, canEdit) {
      set((state) => {
        const allowed = canEdit ?? state.canEdit;
        return {
          meta: { ...state.meta, ...meta },
          canEdit: allowed,
          readOnly: !allowed || state.serverReadOnly,
        };
      });
    },
    undo() {
      if (canWrite(get())) get().binding?.undo();
    },
    redo() {
      if (canWrite(get())) get().binding?.redo();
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
  }));
}

/** Écriture possible : droits, synchronisation faite, session valide. */
export function canWrite(state: BoardState): boolean {
  if (state.readOnly) return false;
  if (!state.binding) return true;
  return state.synced && state.connection !== 'denied' && state.connection !== 'stale';
}

/** Sélection, calque actif et piste ajustés au nouveau document. */
function follow(state: BoardState, document: BoardDocument, selection?: string[]) {
  const ids = new Set(document.elements.map((element) => element.id));
  const layerIds = new Set(document.layers.map((layer) => layer.id));
  return {
    document,
    selection: (selection ?? state.selection).filter((id) => ids.has(id)),
    activeLayerId: layerIds.has(state.activeLayerId) ? state.activeLayerId : topLayerId(document),
    ...syncTrack(state, document),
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

export const selectDocument = (state: BoardState) => state.document;

/** Piste affichée (ligne principale ou variante), recalculée si le document change. */
export function useTrack(): Track {
  const document = useBoard(selectDocument);
  const branchId = useBoard((state) => state.branchId);
  return useMemo(() => getTrack(document, branchId), [document, branchId]);
}
export const selectDirty = (state: BoardState) => state.pending;
