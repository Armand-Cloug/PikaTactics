'use client';

import { HocuspocusProvider, WebSocketStatus } from '@hocuspocus/provider';
import {
  boardRoot,
  isBoardEmpty,
  readBoardDocument,
  writeBoardDocument,
} from '@pika-tactics/tactical-engine/yjs';
import type { MapLevel } from '@pika-tactics/tactical-engine';
import type { StoreApi } from 'zustand';
import * as Y from 'yjs';
import type { BoardState, Peer, PeerView } from '../board/store';

/**
 * Session collaborative d'une stratégie (ADR 0016) : document Yjs partagé
 * avec le service collaboratif (Hocuspocus), seule autorité sur l'état
 * courant ; présence (curseurs, sélections, phase affichée, présentateur).
 *
 * Les modifications locales vivent dans le document Yjs : hors ligne, elles
 * sont conservées en mémoire et envoyées à la reconnexion ; le serveur les
 * enregistre en base (message `stored`).
 */

/** Origine des transactions locales (suivies par l'annulation). */
const LOCAL = Symbol('pika-local');

export type SessionMode = 'edit' | 'briefing';

export interface BoardSession {
  /** Demande un enregistrement immédiat ; true si tout est enregistré. */
  flush(timeoutMs?: number): Promise<boolean>;
  /** Curseur sur la carte (coordonnées du plateau), null = hors carte. */
  cursor(point: { x: number; y: number } | null): void;
  /** Présentation du Briefing (null = arrêt). */
  present(view: (PeerView & { playing: boolean }) | null): void;
  /** Signale aux autres participants un changement hors document. */
  notify(type: 'comments' | 'meta'): void;
  destroy(): void;
}

export interface SessionOptions {
  url: string;
  strategyId: string;
  epoch: number;
  mode: SessionMode;
  store: StoreApi<BoardState>;
  /** Document remplacé (restauration, nouvelle époque) : recharger la page. */
  onStale(): void;
  /** Métadonnées modifiées par un autre participant. */
  onMeta?(): void;
}

/** URL WebSocket : configurée, sinon même origine (`/collab`, Traefik). */
export function collabUrl(configured: string | null): string {
  if (configured) return configured;
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/collab`;
}

const LEVELS: readonly MapLevel[] = ['main', 'lower'];

function readPeer(clientId: number, raw: Record<string, unknown>): Peer | null {
  const user = raw.user as Peer['user'] | undefined;
  if (!user || typeof user.id !== 'string' || typeof user.name !== 'string') return null;
  return {
    clientId,
    user,
    mode: raw.mode === 'briefing' ? 'briefing' : 'edit',
    view: raw.view as PeerView | undefined,
    cursor:
      raw.cursor && LEVELS.includes((raw.cursor as { level: MapLevel }).level)
        ? (raw.cursor as Peer['cursor'])
        : undefined,
    selection: Array.isArray(raw.selection) ? (raw.selection as string[]) : undefined,
    presenting: raw.presenting as Peer['presenting'],
  };
}

export function startBoardSession(options: SessionOptions): BoardSession {
  const { store, mode } = options;
  const doc = new Y.Doc();
  const undoManager = new Y.UndoManager(boardRoot(doc), {
    trackedOrigins: new Set([LOCAL]),
    // Chaque action est une étape d'annulation (comme avant la v0.4).
    captureTimeout: 0,
  });
  let destroyed = false;
  let synced = false;
  /**
   * Toutes les modifications locales sont en base : faux dès une modification
   * locale, vrai quand le serveur confirme un enregistrement qui les couvre
   * (message `stored` propre à cette connexion, suppressions comprises).
   */
  let upToDate = true;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  const waiters = new Set<() => void>();

  const set = (changes: Parameters<BoardState['setCollab']>[0]) => {
    if (!destroyed) store.getState().setCollab(changes);
  };

  function refreshPending() {
    const pending = !upToDate;
    if (store.getState().pending !== pending) set({ pending });
    if (!pending) for (const resolve of waiters) resolve();
  }

  // Mises à jour non locales (synchronisation, autres participants,
  // annulation) : relues une fois par tâche, avant toute action de
  // l'utilisateur (le store reste aligné sur le document partagé).
  let readQueued = false;
  function scheduleRead() {
    if (readQueued) return;
    readQueued = true;
    queueMicrotask(() => {
      readQueued = false;
      if (destroyed || !synced) return;
      store.getState().receive(readBoardDocument(doc));
    });
  }
  doc.on('update', (_update: Uint8Array, origin: unknown) => {
    if (origin !== LOCAL) scheduleRead();
    if (origin === LOCAL || origin === undoManager) {
      upToDate = false;
      refreshPending();
    }
  });

  const updateUndo = () => set({ canUndo: undoManager.canUndo(), canRedo: undoManager.canRedo() });
  undoManager.on('stack-item-added', updateUndo);
  undoManager.on('stack-item-popped', updateUndo);
  undoManager.on('stack-cleared', updateUndo);

  function refuse(reason: string) {
    if (reason === 'stale') {
      set({ connection: 'stale' });
      provider.disconnect();
      options.onStale();
    } else if (reason === 'forbidden' || reason === 'unauthenticated') {
      set({ connection: 'denied' });
      provider.disconnect();
    } else {
      // Service occupé ou API indisponible : nouvel essai.
      set({ connection: 'offline' });
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = setTimeout(() => {
        retryTimer = null;
        if (destroyed) return;
        provider.disconnect();
        void provider.connect();
      }, 4000);
    }
  }

  const provider = new HocuspocusProvider({
    url: options.url,
    name: `strategy:${options.strategyId}:${options.epoch}`,
    document: doc,
    // Pas un secret : le mode demandé. L'identité vient du cookie de session.
    token: mode,
    onStatus({ status }) {
      const connection = store.getState().connection;
      if (connection === 'denied' || connection === 'stale') return;
      if (status === WebSocketStatus.Disconnected) set({ connection: 'offline' });
      else if (status === WebSocketStatus.Connecting)
        set({ connection: synced ? 'offline' : 'connecting' });
    },
    onAuthenticated({ scope }) {
      set({ connection: 'connected', serverReadOnly: scope === 'readonly' });
    },
    onAuthenticationFailed({ reason }) {
      refuse(reason);
    },
    onClose({ event }) {
      // Fermeture du document par le serveur (accès retiré, document
      // remplacé, API indisponible) : la raison est transmise.
      if (['stale', 'forbidden', 'unauthenticated', 'unavailable', 'busy'].includes(event.reason)) {
        refuse(event.reason);
      }
    },
    onSynced({ state }) {
      if (!state || destroyed) return;
      if (isBoardEmpty(doc)) return;
      if (!synced) {
        synced = true;
        store.getState().receive(readBoardDocument(doc));
        set({ synced: true, pending: false });
      }
    },
    onStateless({ payload }) {
      let message: Record<string, unknown>;
      try {
        message = JSON.parse(payload) as Record<string, unknown>;
      } catch {
        return;
      }
      if (message.type === 'stored') {
        // Modifications encore en route vers le serveur : pas couvertes.
        upToDate = message.upToDate === true && !provider.hasUnsyncedChanges;
        set({
          ...(typeof message.revision === 'number' ? { revision: message.revision } : {}),
          ...(typeof message.at === 'string' ? { lastStoredAt: Date.parse(message.at) } : {}),
        });
        refreshPending();
      } else if (message.type === 'access') {
        set({ serverReadOnly: message.readOnly === true });
      } else if (message.type === 'comments') {
        set({ commentsVersion: store.getState().commentsVersion + 1 });
      } else if (message.type === 'meta') {
        options.onMeta?.();
      }
    },
    onAwarenessChange({ states }) {
      const own = doc.clientID;
      const peers: Peer[] = [];
      for (const { clientId, ...state } of states) {
        if (clientId === own) continue;
        const peer = readPeer(clientId, state);
        if (peer) peers.push(peer);
      }
      set({ peers });
    },
  });

  store.getState().bind({
    write(next) {
      writeBoardDocument(doc, next, LOCAL);
    },
    undo() {
      undoManager.undo();
    },
    redo() {
      undoManager.redo();
    },
  });

  // Présence : phase affichée et sélection publiées à chaque changement.
  const awareness = provider.awareness;
  const publishView = (state: BoardState) => {
    awareness?.setLocalStateField('view', {
      phase: state.phaseIndex,
      branch: state.branchId,
      level: state.level,
    });
    awareness?.setLocalStateField('selection', state.selection.slice(0, 100));
  };
  publishView(store.getState());
  const unsubscribe = store.subscribe((state, previous) => {
    if (
      state.phaseIndex !== previous.phaseIndex ||
      state.branchId !== previous.branchId ||
      state.level !== previous.level ||
      state.selection !== previous.selection
    ) {
      publishView(state);
    }
  });

  let presentingSince: number | null = null;

  // Curseur : au plus ~20 envois par seconde.
  let cursorTimer: ReturnType<typeof setTimeout> | null = null;
  let nextCursor: { x: number; y: number } | null = null;
  const sendCursor = () => {
    cursorTimer = null;
    awareness?.setLocalStateField(
      'cursor',
      nextCursor
        ? {
            x: Math.round(nextCursor.x * 10) / 10,
            y: Math.round(nextCursor.y * 10) / 10,
            level: store.getState().level,
          }
        : null,
    );
  };

  return {
    flush(timeoutMs = 5000) {
      refreshPending();
      if (!store.getState().pending) return Promise.resolve(true);
      provider.sendStateless(JSON.stringify({ type: 'flush' }));
      return new Promise((resolve) => {
        const done = () => {
          clearTimeout(timer);
          waiters.delete(done);
          resolve(!store.getState().pending);
        };
        const timer = setTimeout(done, timeoutMs);
        waiters.add(done);
      });
    },
    cursor(point) {
      nextCursor = point;
      cursorTimer ??= setTimeout(sendCursor, 50);
    },
    present(view) {
      // `since` : début de la présentation (le plus récent présentateur l'emporte).
      if (!view) presentingSince = null;
      else presentingSince ??= Date.now();
      awareness?.setLocalStateField(
        'presenting',
        view && presentingSince !== null ? { ...view, since: presentingSince } : null,
      );
    },
    notify(type) {
      provider.sendStateless(JSON.stringify({ type }));
    },
    destroy() {
      destroyed = true;
      unsubscribe();
      if (retryTimer) clearTimeout(retryTimer);
      if (cursorTimer) clearTimeout(cursorTimer);
      for (const resolve of waiters) resolve();
      store.getState().bind(null);
      provider.destroy();
      undoManager.destroy();
      doc.destroy();
    },
  };
}
