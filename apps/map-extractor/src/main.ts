import { constants } from 'node:fs';
import { access, writeFile } from 'node:fs/promises';
import pino from 'pino';
import { ExtractorApiError, HttpExtractorApi } from './api-client';
import { loadExtractorEnv } from './config';
import { Source2ViewerDecoder } from './decoder';
import { runExtraction } from './pipeline';
import { SteamDepot } from './steam/depot';

/**
 * Service map-extractor (ADR 0012) : attend qu'un administrateur demande une
 * extraction, puis récupère les radars dans les fichiers de CS2 et les
 * transmet à l'API. Aucun port ouvert, aucun accès à la base ni aux radars
 * stockés : uniquement l'API (réseau interne) et Steam (sortant).
 */
async function main(): Promise<void> {
  const env = loadExtractorEnv();
  const logger = pino({ level: env.LOG_LEVEL, base: { service: 'map-extractor' } });

  try {
    await access(env.S2V_CLI_PATH, constants.X_OK);
  } catch {
    logger.fatal(
      { path: env.S2V_CLI_PATH },
      'Source2Viewer-CLI introuvable : image Docker, ou `npm run tools:install -w @pika-tactics/map-extractor` en local',
    );
    process.exit(1);
  }

  const api = new HttpExtractorApi(env.API_INTERNAL_URL, env.MAP_EXTRACTOR_TOKEN);
  const decoder = new Source2ViewerDecoder(env.S2V_CLI_PATH);
  const controller = new AbortController();
  const touchHealth = () => {
    writeFile(env.HEALTH_FILE, String(Date.now())).catch(() => undefined);
  };

  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      logger.info({ signal }, 'arrêt demandé');
      controller.abort();
    });
  }

  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms);
      controller.signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
    });

  logger.info({ version: env.APP_VERSION, api: env.API_INTERNAL_URL }, 'en attente de demandes');
  let apiReachable = true;
  while (!controller.signal.aborted) {
    touchHealth();
    try {
      const job = await api.claim(env.APP_VERSION);
      if (!apiReachable) logger.info('API de nouveau joignable');
      apiReachable = true;
      if (job) {
        logger.info({ jobId: job.id, kind: job.kind }, 'extraction démarrée');
        const status = await runExtraction(job, {
          depot: new SteamDepot(logger),
          decoder,
          api,
          logger,
          workDir: env.WORK_DIR,
          signal: controller.signal,
          onTick: touchHealth,
        });
        logger.info({ jobId: job.id, status }, 'extraction terminée');
        continue;
      }
    } catch (error) {
      if (apiReachable) {
        if (error instanceof ExtractorApiError && error.status === 404) {
          logger.error(
            'API : accès refusé. MAP_EXTRACTOR_TOKEN doit être identique pour l’API et ce service (docs/architecture/map-extraction.md)',
          );
        } else {
          logger.warn(
            { err: error instanceof Error ? error.message : 'inconnue' },
            'API injoignable',
          );
        }
      }
      apiReachable = false;
    }
    await sleep(env.POLL_INTERVAL_MS);
  }
  logger.info('arrêté');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
