import type { Database } from '@pika-tactics/database';
import type { Redis } from 'ioredis';
import type { Env } from '../config/env';
import type { CollabNotifier } from '../lib/collab-notifier';
import type { LeetifyClient } from '../modules/analytics/leetify.client';
import type { FetchLike } from '../modules/auth/steam-openid';
import type { AuthContext, SessionService } from '../modules/auth/sessions.service';
import type { Metrics } from './metrics';

/** Dépendances injectées dans l'application (remplaçables en test). */
export interface AppDependencies {
  env: Env;
  db: Database;
  redis: Redis;
  /** Implémentation fetch pour Steam (simulée dans les tests d'intégration). */
  fetchImpl?: FetchLike;
  /** Avertissement du service collaboratif (remplacé par un espion en test). */
  collab?: CollabNotifier;
  /** Implémentation fetch pour l'API Leetify (simulée dans les tests d'intégration). */
  leetifyFetch?: FetchLike;
}

declare module 'fastify' {
  interface FastifyInstance {
    env: Env;
    db: Database;
    redis: Redis;
    sessions: SessionService;
    metrics: Metrics;
    fetchImpl: FetchLike;
    collab: CollabNotifier;
    leetify: LeetifyClient;
  }
  interface FastifyRequest {
    auth: AuthContext | null;
  }
}
