import type { IncomingMessage } from 'node:http';
import { Server, type Connection, type Document } from '@hocuspocus/server';
import { repairDocument } from '@pika-tactics/tactical-engine';
import {
  encodeBoardDocument,
  readBoardDocument,
  writeBoardDocument,
} from '@pika-tactics/tactical-engine/yjs';
import pino from 'pino';
import * as Y from 'yjs';
import { authorizeDocumentAccess, type AccessDecision } from './authentication/authorize';
import { sessionTokenFromCookieHeader } from './authentication/cookies';
import { loadCollabEnv } from './config';
import { DocumentStore, StaleDocumentError, parseDocumentName } from './documents/store';
import { colorFor, sanitizePresence, type PresenceContext } from './presence/awareness';
import { safeEqual } from './internal';

interface CollabContext extends PresenceContext {
  /** Jeton de session (mémoire uniquement) : revérification des droits. */
  sessionToken: string;
}

/** Refus transmis au client (`onAuthenticationFailed({ reason })`). */
function refuse(reason: string): never {
  throw Object.assign(new Error(reason), { reason });
}

function reasonOf(decision: AccessDecision): string {
  if (decision.reason === 'STALE') return 'stale';
  if (decision.reason === 'UNAUTHENTICATED') return 'unauthenticated';
  if (decision.reason === 'API_ERROR' || decision.reason === 'API_UNAVAILABLE') {
    return 'unavailable';
  }
  return 'forbidden';
}

function rejectUpgrade(
  socket: { write(data: string): void; destroy(): void },
  status: string,
): never {
  socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  socket.destroy();
  // Hocuspocus interrompt le traitement lorsqu'un hook rejette avec null.
  throw null;
}

async function readBody(request: IncomingMessage, limit: number): Promise<string> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    size += (chunk as Buffer).byteLength;
    if (size > limit) throw new Error('corps trop volumineux');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function main(): Promise<void> {
  const env = loadCollabEnv();
  const logger = pino({ level: env.LOG_LEVEL, base: { service: 'collaboration' } });
  const secureCookies = env.PUBLIC_URL.startsWith('https://');
  const store = new DocumentStore({
    apiUrl: env.API_INTERNAL_URL,
    internalToken: env.INTERNAL_API_TOKEN,
  });
  const authorize = (sessionToken: string, documentName: string) =>
    authorizeDocumentAccess({
      apiUrl: env.API_INTERNAL_URL,
      internalToken: env.INTERNAL_API_TOKEN,
      sessionToken,
      documentName,
    });

  /**
   * Suivi exact de l'enregistrement : chaque mise à jour appliquée reçoit un
   * numéro (par document) ; on retient pour chaque connexion le numéro de sa
   * dernière modification et, par document, le numéro couvert par le dernier
   * enregistrement réussi. Un client sait ainsi si ses modifications sont en
   * base (y compris les suppressions, qui n'avancent pas l'horloge Yjs).
   */
  const sequence = new Map<string, number>();
  const lastChangeOf = new WeakMap<Connection, number>();
  const lastStored = new Map<string, { revision: number | null; at: string | null; seq: number }>();
  const storedMessage = (connection: Connection, name: string) => {
    const stored = lastStored.get(name) ?? { revision: null, at: null, seq: 0 };
    return JSON.stringify({
      type: 'stored',
      revision: stored.revision,
      at: stored.at,
      upToDate: (lastChangeOf.get(connection) ?? 0) <= stored.seq,
    });
  };
  /** Octets reçus depuis la dernière mesure de taille, par document. */
  const unmeasured = new Map<string, number>();
  /** Documents trop volumineux : fermés, compactés à la décharge. */
  const oversized = new Set<string>();
  let connections = 0;

  const server = new Server<CollabContext>({
    name: 'pika-tactics-collaboration',
    address: env.HOST,
    port: env.PORT,
    quiet: true,
    stopOnSignals: false,
    timeout: 30_000,
    authenticationTimeout: 10_000,
    debounce: env.COLLAB_STORE_DEBOUNCE_MS,
    maxDebounce: env.COLLAB_STORE_MAX_DEBOUNCE_MS,
    unloadImmediately: true,
    websocketOptions: { maxPayload: env.COLLAB_MAX_MESSAGE_BYTES },

    async onRequest({ request, response }) {
      const path = (request.url ?? '/').split('?')[0];
      if (path === '/health/live' || path === '/health/ready') {
        response.writeHead(200, {
          'content-type': 'application/json',
          'cache-control': 'no-store',
        });
        response.end(JSON.stringify({ status: 'ok', connections }));
        throw null;
      }
      // Demande de revérification par l'API (droits modifiés). Jamais routé par
      // Traefik (seul /collab l'est) et protégé par le jeton interne.
      if (path === '/internal/revalidate' && request.method === 'POST') {
        const header = request.headers.authorization ?? '';
        const provided = header.startsWith('Bearer ') ? header.slice(7) : '';
        if (!provided || !safeEqual(provided, env.INTERNAL_API_TOKEN)) {
          response.writeHead(404, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ error: { code: 'NOT_FOUND' } }));
          throw null;
        }
        let prefix: string | undefined;
        try {
          const body = JSON.parse((await readBody(request, 1024)) || '{}') as {
            documentPrefix?: unknown;
          };
          if (typeof body.documentPrefix === 'string' && body.documentPrefix.length <= 80) {
            prefix = body.documentPrefix;
          }
        } catch {
          response.writeHead(400, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ error: { code: 'BAD_REQUEST' } }));
          throw null;
        }
        void revalidate(prefix);
        response.writeHead(202, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ status: 'accepted' }));
        throw null;
      }
      response.writeHead(404, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: { code: 'NOT_FOUND' } }));
      throw null;
    },

    async onUpgrade({ request, socket }) {
      const path = (request.url ?? '/').split('?')[0];
      if (path !== env.COLLAB_PATH) rejectUpgrade(socket, '404 Not Found');
      // Protection contre le détournement de WebSocket inter-sites (CSWSH).
      if (request.headers.origin !== env.PUBLIC_URL) {
        logger.warn({ origin: request.headers.origin ?? null }, 'upgrade refusé : origine');
        rejectUpgrade(socket, '403 Forbidden');
      }
      if (connections >= env.COLLAB_MAX_CONNECTIONS)
        rejectUpgrade(socket, '503 Service Unavailable');
    },

    async onConnect() {
      connections += 1;
    },

    async onDisconnect() {
      connections = Math.max(0, connections - 1);
    },

    async onAuthenticate({ requestHeaders, documentName, connectionConfig, token, instance }) {
      // Le jeton du protocole n'authentifie rien : il indique le mode demandé.
      const sessionToken = sessionTokenFromCookieHeader(
        requestHeaders.get('cookie'),
        secureCookies,
      );
      if (!sessionToken) refuse('unauthenticated');
      if (!parseDocumentName(documentName)) refuse('forbidden');
      if (oversized.has(documentName)) refuse('busy');
      const open = instance.documents.get(documentName)?.getConnectionsCount() ?? 0;
      if (open >= env.COLLAB_MAX_CONNECTIONS_PER_DOCUMENT) refuse('busy');
      const decision = await authorize(sessionToken, documentName);
      if (!decision.allowed || !decision.user) {
        logger.info({ reason: decision.reason }, 'accès au document refusé');
        refuse(reasonOf(decision));
      }
      const mode = token === 'briefing' ? 'briefing' : 'edit';
      // Briefing : jamais d'écriture, même pour un éditeur.
      connectionConfig.readOnly = decision.readOnly || mode === 'briefing';
      const context: CollabContext = {
        sessionToken,
        mode,
        canPresent: !decision.readOnly,
        user: { ...decision.user, color: colorFor(decision.user.id) },
      };
      return context;
    },

    async onLoadDocument({ document, documentName }) {
      let loaded;
      try {
        loaded = await store.load(documentName);
      } catch (error) {
        if (error instanceof StaleDocumentError) refuse('stale');
        throw error;
      }
      if (loaded.state) {
        Y.applyUpdate(document, loaded.state);
        return;
      }
      // Premier chargement (ou document remplacé) : construit depuis le JSON
      // puis enregistré aussitôt, pour que tout rechargement ultérieur repose
      // sur les mêmes structures Yjs que les clients (sans doublon à la fusion).
      writeBoardDocument(document, repairDocument(loaded.document));
      await store.store(documentName, {
        state: Y.encodeStateAsUpdate(document),
        document: readBoardDocument(document),
        editorId: null,
        kind: 'initial',
      });
    },

    async afterLoadDocument({ documentName }) {
      // État chargé = état persisté.
      sequence.set(documentName, 0);
      lastStored.set(documentName, { revision: null, at: null, seq: 0 });
    },

    async onChange({ document, documentName, update, connection }) {
      // Avant tout `await` : numérotée dans l'ordre d'application.
      const seq = (sequence.get(documentName) ?? 0) + 1;
      sequence.set(documentName, seq);
      if (connection) lastChangeOf.set(connection, seq);
      const bytes = (unmeasured.get(documentName) ?? 0) + update.byteLength;
      if (bytes < 128 * 1024) {
        unmeasured.set(documentName, bytes);
        return;
      }
      unmeasured.set(documentName, 0);
      const size = Y.encodeStateAsUpdate(document).byteLength;
      if (size > env.COLLAB_MAX_DOCUMENT_BYTES && !oversized.has(documentName)) {
        logger.warn({ size }, 'document trop volumineux : fermeture puis compaction');
        oversized.add(documentName);
        setImmediate(() => server.hocuspocus.closeConnections(documentName));
      }
    },

    async onStoreDocument({ document, documentName, lastContext, clientsCount }) {
      const derived = readBoardDocument(document);
      const seq = sequence.get(documentName) ?? 0;
      let state = Y.encodeStateAsUpdate(document);
      // Compaction (état reconstruit, nouvelle époque) seulement sans client
      // connecté : un client garderait sinon d'anciennes structures.
      const compact =
        clientsCount === 0 &&
        (oversized.has(documentName) || state.byteLength > env.COLLAB_COMPACT_BYTES);
      if (compact) state = encodeBoardDocument(derived);
      try {
        const result = await store.store(documentName, {
          state,
          document: derived,
          editorId: lastContext?.user?.id ?? null,
          kind: compact ? 'compact' : 'update',
        });
        const previous = lastStored.get(documentName)?.seq ?? 0;
        lastStored.set(documentName, {
          revision: result.revision,
          at: new Date().toISOString(),
          seq: Math.max(previous, seq),
        });
        if (compact) logger.info({ bytes: state.byteLength }, 'document compacté');
        // Message propre à chaque connexion (ses modifications sont-elles couvertes ?).
        for (const connection of document.getConnections()) {
          connection.sendStateless(storedMessage(connection, documentName));
        }
      } catch (error) {
        if (error instanceof StaleDocumentError) {
          // Remplacé entre-temps (restauration…) : cette session est abandonnée
          // sans rien écraser ; les clients rechargent la nouvelle époque.
          logger.info('session périmée abandonnée');
          if (clientsCount > 0) server.hocuspocus.closeConnections(documentName);
          return;
        }
        throw error;
      }
    },

    async afterUnloadDocument({ documentName }) {
      lastStored.delete(documentName);
      sequence.delete(documentName);
      unmeasured.delete(documentName);
      oversized.delete(documentName);
    },

    async beforeHandleAwareness({ context, states }) {
      if (!context) return;
      for (const [clientId, raw] of states) {
        const clean = sanitizePresence(raw, context);
        if (clean) states.set(clientId, clean);
        else states.set(clientId, {});
      }
    },

    async onStateless({ connection, document, payload }) {
      if (payload.length > 256) return;
      let message: { type?: unknown };
      try {
        message = JSON.parse(payload) as { type?: unknown };
      } catch {
        return;
      }
      const context = connection.context as CollabContext;
      if (message.type === 'flush') {
        // Enregistrer maintenant (bouton « Enregistrer », avant une version…).
        const id = `onStoreDocument-${document.name}`;
        if (server.hocuspocus.debouncer.isDebounced(id)) server.hocuspocus.debouncer.executeNow(id);
        else if (!server.hocuspocus.debouncer.isCurrentlyExecuting(id)) {
          connection.sendStateless(storedMessage(connection, document.name));
        }
      } else if (message.type === 'comments' || (message.type === 'meta' && context.canPresent)) {
        // Simple signal (aucune donnée du client relayée) : les autres rechargent par l'API.
        document.broadcastStateless(
          JSON.stringify({ type: message.type }),
          (other) => other !== connection,
        );
      }
    },
  });

  /**
   * Revérifie chaque connexion auprès de l'API : accès retiré → connexion
   * fermée ; droit d'édition changé → lecture seule mise à jour. Échec fermé :
   * une API injoignable ferme aussi les connexions (les clients gardent leurs
   * modifications locales et se reconnectent ensuite).
   */
  let revalidating: Promise<void> | null = null;
  async function revalidate(prefix?: string): Promise<void> {
    if (revalidating) await revalidating;
    revalidating = (async () => {
      const decisions = new Map<string, Promise<AccessDecision>>();
      const documents: Document[] = [...server.hocuspocus.documents.values()];
      for (const document of documents) {
        if (prefix && !document.name.startsWith(prefix)) continue;
        for (const connection of document.getConnections()) {
          const context = connection.context as CollabContext | undefined;
          if (!context?.sessionToken) continue;
          const key = `${context.sessionToken}\u0000${document.name}`;
          let pending = decisions.get(key);
          if (!pending) {
            pending = authorize(context.sessionToken, document.name);
            decisions.set(key, pending);
          }
          const decision = await pending;
          if (!decision.allowed) {
            connection.close({ code: 4403, reason: reasonOf(decision) });
            continue;
          }
          context.canPresent = !decision.readOnly;
          const readOnly = decision.readOnly || context.mode === 'briefing';
          if (connection.readOnly !== readOnly) {
            connection.readOnly = readOnly;
            connection.sendStateless(JSON.stringify({ type: 'access', readOnly }));
          }
        }
      }
    })();
    try {
      await revalidating;
    } finally {
      revalidating = null;
    }
  }

  const timer = setInterval(() => {
    void revalidate().catch((error: unknown) =>
      logger.error({ error: error instanceof Error ? error.message : error }, 'revalidation'),
    );
    // Enregistrements échoués (API indisponible) : nouvel essai.
    server.hocuspocus.retryFailedStores();
  }, env.COLLAB_REVALIDATE_SECONDS * 1000);
  timer.unref();

  await server.listen();
  logger.info(
    { host: env.HOST, port: env.PORT, path: env.COLLAB_PATH, version: env.APP_VERSION },
    'service collaboratif démarré',
  );

  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    clearInterval(timer);
    logger.info({ signal }, 'arrêt en cours');
    const force = setTimeout(() => process.exit(1), 15_000);
    force.unref();
    // Ferme les connexions et enregistre les modifications en attente.
    await server.destroy();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
