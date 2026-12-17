import { Server } from '@hocuspocus/server';
import pino from 'pino';
import { authorizeDocumentAccess } from './authentication/authorize';
import { sessionTokenFromCookieHeader } from './authentication/cookies';
import { loadCollabEnv } from './config';

interface CollabContext {
  user: { id: string; name: string };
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

async function main(): Promise<void> {
  const env = loadCollabEnv();
  const logger = pino({ level: env.LOG_LEVEL, base: { service: 'collaboration' } });
  const secureCookies = env.PUBLIC_URL.startsWith('https://');
  let connections = 0;

  const server = new Server<CollabContext>({
    name: 'pika-tactics-collaboration',
    address: env.HOST,
    port: env.PORT,
    quiet: true,
    stopOnSignals: false,
    timeout: 30_000,
    authenticationTimeout: 10_000,
    websocketOptions: { maxPayload: env.COLLAB_MAX_MESSAGE_BYTES },

    async onRequest({ request, response }) {
      const path = (request.url ?? '/').split('?')[0];
      if (path === '/health/live' || path === '/health/ready') {
        response.writeHead(200, {
          'content-type': 'application/json',
          'cache-control': 'no-store',
        });
        response.end(JSON.stringify({ status: 'ok', connections }));
      } else {
        response.writeHead(404, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ error: { code: 'NOT_FOUND' } }));
      }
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

    async onAuthenticate({ requestHeaders, documentName, connectionConfig }) {
      const sessionToken = sessionTokenFromCookieHeader(
        requestHeaders.get('cookie'),
        secureCookies,
      );
      if (!sessionToken) throw new Error('unauthenticated');
      const decision = await authorizeDocumentAccess({
        apiUrl: env.API_INTERNAL_URL,
        internalToken: env.INTERNAL_API_TOKEN,
        sessionToken,
        documentName,
      });
      if (!decision.allowed || !decision.user) {
        logger.info({ reason: decision.reason }, 'accès au document refusé');
        throw new Error('forbidden');
      }
      connectionConfig.readOnly = decision.readOnly;
      return { user: decision.user };
    },
  });

  await server.listen();
  logger.info(
    { host: env.HOST, port: env.PORT, path: env.COLLAB_PATH, version: env.APP_VERSION },
    'service collaboratif démarré',
  );

  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    logger.info({ signal }, 'arrêt en cours');
    const force = setTimeout(() => process.exit(1), 15_000);
    force.unref();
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
