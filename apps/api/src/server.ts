import { createDatabaseClient } from '@pika-tactics/database';
import { Redis } from 'ioredis';
import { buildApp } from './app';
import { loadEnv } from './config/env';

const SESSION_PURGE_INTERVAL_MS = 6 * 60 * 60 * 1000;

async function main(): Promise<void> {
  const env = loadEnv();
  const db = createDatabaseClient({
    url: env.DATABASE_URL,
    connectionLimit: env.DATABASE_POOL_SIZE,
  });
  const redis = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: 2,
    enableOfflineQueue: false,
    lazyConnect: true,
  });
  await redis.connect();

  const app = await buildApp({ env, db, redis });

  const purge = setInterval(() => {
    app.sessions
      .purge()
      .then((count) => count > 0 && app.log.info({ count }, 'sessions expirées purgées'))
      .catch((error: unknown) => app.log.error({ err: error }, 'purge des sessions échouée'));
  }, SESSION_PURGE_INTERVAL_MS);
  purge.unref();

  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    app.log.info({ signal }, 'arrêt en cours');
    clearInterval(purge);
    const force = setTimeout(() => process.exit(1), 15_000);
    force.unref();
    try {
      await app.close();
      await Promise.allSettled([db.$disconnect(), redis.quit()]);
      process.exit(0);
    } catch (error) {
      app.log.error({ err: error }, 'arrêt en erreur');
      process.exit(1);
    }
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await app.listen({ host: env.HOST, port: env.PORT });
}

main().catch((error: unknown) => {
  // Les erreurs de configuration ne contiennent jamais la valeur des secrets.
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
