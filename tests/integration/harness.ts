import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDatabaseClient, type Database, type PlatformRole } from '@pika-tactics/database';
import type { FastifyInstance } from 'fastify';
import { Redis } from 'ioredis';
import { vi } from 'vitest';
import { buildApp } from '../../apps/api/src/app';
import { loadEnv } from '../../apps/api/src/config/env';
import type { CollabNotifier } from '../../apps/api/src/lib/collab-notifier';
import type { FetchLike } from '../../apps/api/src/modules/auth/steam-openid';
import { TEST_DATABASE_URL, TEST_REDIS_URL } from './env';

export const PUBLIC_URL = 'http://pika.test';
export const INTERNAL_TOKEN = 'integration-internal-token-0123456789abcdef';
export const CSRF = { 'x-pika-csrf': '1', origin: PUBLIC_URL };

export interface Harness {
  app: FastifyInstance;
  db: Database;
  redis: Redis;
  steam: ReturnType<typeof vi.fn<FetchLike>>;
  /** API Leetify simulée (transport HTTP) : données fictives propres aux tests. */
  leetify: ReturnType<typeof vi.fn<FetchLike>>;
  /** Avertissements envoyés au service collaboratif (espion). */
  collab: { revalidate: ReturnType<typeof vi.fn<CollabNotifier['revalidate']>> };
  /** Dossier des fichiers (radars, captures) propre à ce harnais. */
  assetsDir: string;
  close(): Promise<void>;
}

/**
 * Application complète reliée à la base de test. Steam est simulé au niveau
 * du transport HTTP (fetch injecté) : la logique de vérification est réelle.
 * Aucun mécanisme de contournement n'existe dans l'application elle-même.
 */
export const LEETIFY_TEST_KEY = 'integration-leetify-key-fictive';
export const LEETIFY_TEST_URL = 'https://leetify.test';
export const MAP_EXTRACTOR_TOKEN = 'integration-map-extractor-token-0123456789abcdef';

export async function createHarness(
  options: {
    mapExtractorToken?: string | null;
    globalRateLimit?: number;
    /** Clé Leetify fictive ; `null` = intégration non configurée. */
    leetifyKey?: string | null;
    env?: Record<string, string>;
  } = {},
): Promise<Harness> {
  const assetsDir = mkdtempSync(path.join(tmpdir(), 'pika-assets-it-'));
  const env = loadEnv({
    NODE_ENV: 'test',
    PUBLIC_URL,
    DATABASE_URL: TEST_DATABASE_URL,
    REDIS_URL: TEST_REDIS_URL,
    SESSION_SECRET: 'integration-session-secret-0123456789abcdef',
    INTERNAL_API_TOKEN: INTERNAL_TOKEN,
    ...(options.mapExtractorToken === null
      ? {}
      : { MAP_EXTRACTOR_TOKEN: options.mapExtractorToken ?? MAP_EXTRACTOR_TOKEN }),
    METRICS_TOKEN: 'integration-metrics-token-0123456789abcdef',
    LOG_LEVEL: 'silent',
    RATE_LIMIT_GLOBAL_PER_MINUTE: String(options.globalRateLimit ?? 10000),
    ASSETS_DIR: assetsDir,
    ...(options.leetifyKey === null
      ? {}
      : { LEETIFY_API_KEY: options.leetifyKey ?? LEETIFY_TEST_KEY }),
    LEETIFY_API_BASE_URL: LEETIFY_TEST_URL,
    ...options.env,
  });
  const db = createDatabaseClient({ url: TEST_DATABASE_URL, connectionLimit: 5 });
  const redis = new Redis(TEST_REDIS_URL, { lazyConnect: true });
  await redis.connect();
  const steam = vi.fn<FetchLike>();
  const leetify = vi.fn<FetchLike>();
  const collab = { revalidate: vi.fn<CollabNotifier['revalidate']>() };
  const app = await buildApp({ env, db, redis, fetchImpl: steam, collab, leetifyFetch: leetify });
  await app.ready();
  return {
    app,
    db,
    redis,
    steam,
    leetify,
    collab,
    assetsDir,
    async close() {
      await app.close();
      await db.$disconnect();
      redis.disconnect();
      rmSync(assetsDir, { recursive: true, force: true });
    },
  };
}

export async function resetData(h: Harness): Promise<void> {
  await h.db.$transaction([
    h.db.auditLog.deleteMany(),
    h.db.communityReport.deleteMany(),
    h.db.communityCopy.deleteMany(),
    h.db.communityComment.deleteMany({ where: { parentId: { not: null } } }),
    h.db.communityComment.deleteMany(),
    h.db.communityFavorite.deleteMany(),
    h.db.communityRating.deleteMany(),
    h.db.communityMedia.deleteMany(),
    h.db.communityPublication.deleteMany(),
    h.db.quizAnswer.deleteMany(),
    h.db.quizAttempt.deleteMany(),
    h.db.quizQuestion.deleteMany(),
    h.db.quiz.deleteMany(),
    h.db.eventComment.deleteMany(),
    h.db.eventChecklistItem.deleteMany(),
    h.db.objectiveCheckpoint.deleteMany(),
    h.db.teamObjective.deleteMany(),
    h.db.trainingItem.deleteMany(),
    h.db.trainingParticipant.deleteMany(),
    h.db.trainingSession.deleteMany(),
    h.db.trainingExercise.deleteMany(),
    h.db.matchPrepItem.deleteMany(),
    h.db.matchParticipant.deleteMany(),
    h.db.matchMap.deleteMany(),
    h.db.match.deleteMany(),
    h.db.economyScenario.deleteMany(),
    h.db.economyRuleSet.deleteMany(),
    h.db.mapExtractionJob.deleteMany(),
    h.db.playbookItem.deleteMany(),
    h.db.playbookLineup.deleteMany(),
    h.db.strategyLineup.deleteMany(),
    h.db.lineupFavorite.deleteMany(),
    h.db.lineupMedia.deleteMany(),
    h.db.lineup.deleteMany(),
    h.db.playbook.deleteMany(),
    h.db.rosterMember.deleteMany(),
    h.db.roster.deleteMany(),
    h.db.teamInvitation.deleteMany(),
    h.db.strategyComment.deleteMany(),
    h.db.strategyCollabState.deleteMany(),
    h.db.strategyVersion.deleteMany(),
    h.db.strategy.deleteMany(),
    h.db.gameMap.deleteMany(),
    h.db.teamMember.deleteMany(),
    h.db.team.deleteMany(),
    h.db.session.deleteMany(),
    h.db.userPreference.deleteMany(),
    h.db.user.deleteMany(),
  ]);
  await h.redis.flushdb();
  h.collab.revalidate.mockClear();
  h.leetify.mockReset();
}

let steamCounter = 1000;
export async function createUser(
  h: Harness,
  options: { role?: PlatformRole; name?: string; createdAt?: Date } = {},
): Promise<{ id: string; steamId64: string; cookie: string }> {
  steamCounter += 1;
  const steamId64 = (76561197960265728n + BigInt(steamCounter)).toString();
  const user = await h.db.user.create({
    data: {
      steamId64,
      personaName: options.name ?? `Player ${steamCounter}`,
      platformRole: options.role ?? 'USER',
      ...(options.createdAt ? { createdAt: options.createdAt } : {}),
      preference: { create: {} },
    },
  });
  const session = await h.app.sessions.create(user.id, 'vitest');
  return { id: user.id, steamId64, cookie: `pika_session=${session.token}` };
}
