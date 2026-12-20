import type { FastifyBaseLogger } from 'fastify';
import type { Redis } from 'ioredis';
import type { z } from 'zod';
import type { Env } from '../../config/env';
import { ApiError } from '../../lib/errors';
import type { Metrics } from '../../plugins/metrics';
import type { FetchLike } from '../auth/steam-openid';
import {
  compactMatches,
  compactMatchSchema,
  leetifyMatchListSchema,
  leetifyMatchSchema,
  leetifyProfileSchema,
  parseLeetify,
  type CompactMatch,
  type LeetifyMatch,
  type LeetifyProfile,
} from './leetify.schemas';

/**
 * Client centralisé de l'API publique Leetify (ADR 0019).
 *
 * - Clé côté serveur uniquement, jamais renvoyée ni journalisée.
 * - Réponses validées (Zod) ; champs non documentés retirés.
 * - Cache Redis temporaire (TTL ≤ 8 h, Redis sans persistance) : aucune
 *   donnée Leetify en base, dans les journaux ni dans les sauvegardes.
 * - Budget global d'appels (minute et jour), pause sur 429 en respectant
 *   Retry-After, coupe-circuit après des pannes répétées.
 * - Déduplication des requêtes identiques simultanées (même processus).
 */

export type LeetifyFailureReason =
  | 'LEETIFY_NOT_CONFIGURED'
  | 'LEETIFY_RATE_LIMITED'
  | 'LEETIFY_BUDGET_EXHAUSTED'
  | 'LEETIFY_UNAUTHORIZED'
  | 'LEETIFY_UNAVAILABLE'
  | 'LEETIFY_INVALID_RESPONSE'
  | 'LEETIFY_NO_DATA';

const MESSAGES: Record<LeetifyFailureReason, string> = {
  LEETIFY_NOT_CONFIGURED: 'L’intégration Leetify n’est pas configurée sur cette instance.',
  LEETIFY_RATE_LIMITED: 'Leetify limite temporairement les appels. Réessayez plus tard.',
  LEETIFY_BUDGET_EXHAUSTED: 'Le quota d’appels Leetify de l’instance est atteint pour le moment.',
  LEETIFY_UNAUTHORIZED: 'Leetify a refusé la clé API configurée.',
  LEETIFY_UNAVAILABLE: 'Leetify est indisponible pour le moment.',
  LEETIFY_INVALID_RESPONSE: 'Réponse Leetify inattendue.',
  LEETIFY_NO_DATA: 'Aucune donnée Leetify disponible (profil absent ou privé).',
};

export function leetifyError(reason: LeetifyFailureReason, retryAfterSeconds?: number): ApiError {
  const details = retryAfterSeconds === undefined ? { reason } : { reason, retryAfterSeconds };
  return new ApiError(
    reason === 'LEETIFY_NO_DATA' ? 'NOT_FOUND' : 'SERVICE_UNAVAILABLE',
    MESSAGES[reason],
    details,
  );
}

export function isLeetifyError(error: unknown, reason?: LeetifyFailureReason): error is ApiError {
  if (!(error instanceof ApiError)) return false;
  const found = (error.details as { reason?: unknown } | undefined)?.reason;
  return typeof found === 'string' && found.startsWith('LEETIFY_') && (!reason || found === reason);
}

export interface Cached<T> {
  data: T;
  /** Date de récupération chez Leetify (ISO). */
  fetchedAt: string;
  /** Expiration du cache temporaire (ISO), au plus 8 h après fetchedAt. */
  expiresAt: string;
}

const PREFIX = 'pika:leetify:';
export const CACHE_PREFIX = `${PREFIX}c:`;
const COOLDOWN_KEY = `${PREFIX}cooldown`;
const BREAKER_KEY = `${PREFIX}breaker`;
const FAILURES_KEY = `${PREFIX}failures`;
const LAST_ERROR_KEY = `${PREFIX}last-error`;
const USAGE_DAYS = 7;
const BREAKER_THRESHOLD = 5;
const BREAKER_SECONDS = 30;
const MAX_RETRY_AFTER = 86_400;
const DEFAULT_RETRY_AFTER = 60;

export type UsageCounter =
  | 'calls'
  | 'cacheHits'
  | 'success'
  | 'notFound'
  | 'rateLimited'
  | 'budgetRefused'
  | 'failures'
  | 'invalid';

export const USAGE_COUNTERS: readonly UsageCounter[] = [
  'calls',
  'cacheHits',
  'success',
  'notFound',
  'rateLimited',
  'budgetRefused',
  'failures',
  'invalid',
];

type Endpoint = 'profile' | 'matches' | 'match' | 'validate';

/** Atomique : compte l'appel dans les fenêtres minute et jour, ou le refuse. */
const BUDGET_SCRIPT = `
local m = redis.call('INCR', KEYS[1])
if m == 1 then redis.call('EXPIRE', KEYS[1], 120) end
local d = redis.call('INCR', KEYS[2])
if d == 1 then redis.call('EXPIRE', KEYS[2], 172800) end
if m > tonumber(ARGV[1]) or d > tonumber(ARGV[2]) then
  redis.call('DECR', KEYS[1])
  redis.call('DECR', KEYS[2])
  return {0, m - 1, d - 1}
end
return {1, m, d}
`;

export function utcDay(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

const minuteKey = (now: number) => `${PREFIX}b:m:${Math.floor(now / 60_000)}`;
const dayKey = (now: number) => `${PREFIX}b:d:${utcDay(new Date(now))}`;
const usageKey = (day: string) => `${PREFIX}u:${day}`;

/** Retry-After en secondes (entier ou date HTTP), borné ; défaut 60 s. */
export function parseRetryAfter(value: string | null, now = Date.now()): number {
  if (!value) return DEFAULT_RETRY_AFTER;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0)
    return Math.min(MAX_RETRY_AFTER, Math.max(1, Math.ceil(seconds)));
  const date = Date.parse(value);
  if (Number.isFinite(date))
    return Math.min(MAX_RETRY_AFTER, Math.max(1, Math.ceil((date - now) / 1000)));
  return DEFAULT_RETRY_AFTER;
}

export interface LeetifyClientOptions {
  env: Pick<
    Env,
    | 'LEETIFY_API_KEY'
    | 'LEETIFY_API_BASE_URL'
    | 'LEETIFY_TIMEOUT_MS'
    | 'LEETIFY_RATE_PER_MINUTE'
    | 'LEETIFY_RATE_PER_DAY'
    | 'LEETIFY_CACHE_TTL_SECONDS'
    | 'LEETIFY_MATCH_CACHE_TTL_SECONDS'
  >;
  redis: Redis;
  fetchImpl: FetchLike;
  logger: FastifyBaseLogger;
  metrics: Metrics;
}

export class LeetifyClient {
  private readonly inflight = new Map<string, Promise<Cached<unknown>>>();

  constructor(private readonly options: LeetifyClientOptions) {}

  get configured(): boolean {
    return Boolean(this.options.env.LEETIFY_API_KEY);
  }

  get limits() {
    const { env } = this.options;
    return {
      perMinute: env.LEETIFY_RATE_PER_MINUTE,
      perDay: env.LEETIFY_RATE_PER_DAY,
      profileTtlSeconds: env.LEETIFY_CACHE_TTL_SECONDS,
      matchTtlSeconds: env.LEETIFY_MATCH_CACHE_TTL_SECONDS,
      timeoutMs: env.LEETIFY_TIMEOUT_MS,
      host: new URL(env.LEETIFY_API_BASE_URL).host,
    };
  }

  /** Profil (classements, ratings, statistiques, matchs récents). */
  profile(steamId: string, options: { force?: boolean } = {}): Promise<Cached<LeetifyProfile>> {
    return this.cached(
      `profile:${steamId}`,
      this.options.env.LEETIFY_CACHE_TTL_SECONDS,
      options.force ?? false,
      async () =>
        this.call(
          'profile',
          `/v3/profile?steam64_id=${encodeURIComponent(steamId)}`,
          leetifyProfileSchema,
          steamId,
        ),
    );
  }

  /** Historique des matchs, compacté (ligne du joueur seulement). */
  matches(steamId: string, options: { force?: boolean } = {}): Promise<Cached<CompactMatch[]>> {
    return this.cached(
      `matches:${steamId}`,
      this.options.env.LEETIFY_CACHE_TTL_SECONDS,
      options.force ?? false,
      async () => {
        const list = await this.call(
          'matches',
          `/v3/profile/matches?steam64_id=${encodeURIComponent(steamId)}`,
          leetifyMatchListSchema,
          steamId,
        );
        return compactMatchSchema.array().parse(compactMatches(list, steamId));
      },
    );
  }

  /** Détail d'un match (identifiant Leetify). */
  match(gameId: string): Promise<Cached<LeetifyMatch>> {
    return this.cached(
      `match:${gameId}`,
      this.options.env.LEETIFY_MATCH_CACHE_TTL_SECONDS,
      false,
      async () =>
        this.call('match', `/v2/matches/${encodeURIComponent(gameId)}`, leetifyMatchSchema),
    );
  }

  /** Vérification de la clé (GET /api-key/validate, documenté dans la spécification). */
  async validateKey(): Promise<{ valid: boolean }> {
    try {
      await this.call('validate', '/api-key/validate', null);
      return { valid: true };
    } catch (error) {
      if (isLeetifyError(error, 'LEETIFY_UNAUTHORIZED')) return { valid: false };
      throw error;
    }
  }

  /** Supprime les entrées en cache d'un joueur (compte supprimé, donnée retirée). */
  async forgetPlayer(steamId: string): Promise<void> {
    await this.options.redis.del(
      `${CACHE_PREFIX}profile:${steamId}`,
      `${CACHE_PREFIX}matches:${steamId}`,
    );
  }

  /** Vide tout le cache Leetify ; retourne le nombre d'entrées supprimées. */
  async purgeCache(): Promise<number> {
    let cursor = '0';
    let deleted = 0;
    do {
      const [next, keys] = await this.options.redis.scan(
        cursor,
        'MATCH',
        `${CACHE_PREFIX}*`,
        'COUNT',
        200,
      );
      cursor = next;
      if (keys.length > 0) deleted += await this.options.redis.del(...keys);
    } while (cursor !== '0');
    return deleted;
  }

  async cachedEntries(): Promise<number> {
    let cursor = '0';
    let count = 0;
    do {
      const [next, keys] = await this.options.redis.scan(
        cursor,
        'MATCH',
        `${CACHE_PREFIX}*`,
        'COUNT',
        200,
      );
      cursor = next;
      count += keys.length;
    } while (cursor !== '0');
    return count;
  }

  /** État d'exploitation pour l'administration (aucune donnée Leetify). */
  async status() {
    const { redis } = this.options;
    const now = Date.now();
    const days = Array.from({ length: USAGE_DAYS }, (_, index) =>
      utcDay(new Date(now - index * 86_400_000)),
    );
    const [minuteUsed, dayUsed, cooldownTtl, breakerTtl, lastError, ...usage] = await Promise.all([
      redis.get(minuteKey(now)),
      redis.get(dayKey(now)),
      redis.pttl(COOLDOWN_KEY),
      redis.pttl(BREAKER_KEY),
      redis.get(LAST_ERROR_KEY),
      ...days.map((day) => redis.hgetall(usageKey(day))),
    ]);
    return {
      configured: this.configured,
      limits: this.limits,
      budget: { minuteUsed: Number(minuteUsed ?? 0), dayUsed: Number(dayUsed ?? 0) },
      cooldownUntil: cooldownTtl > 0 ? new Date(now + cooldownTtl).toISOString() : null,
      breakerOpenUntil: breakerTtl > 0 ? new Date(now + breakerTtl).toISOString() : null,
      lastError: lastError
        ? (JSON.parse(lastError) as { reason: string; status: number | null; at: string })
        : null,
      usage: days.map((day, index) => {
        const counters = (usage[index] ?? {}) as Record<string, string>;
        return {
          day,
          ...Object.fromEntries(
            USAGE_COUNTERS.map((counter) => [counter, Number(counters[counter] ?? 0)]),
          ),
        } as { day: string } & Record<UsageCounter, number>;
      }),
      cachedEntries: await this.cachedEntries(),
    };
  }

  private async count(counter: UsageCounter): Promise<void> {
    const key = usageKey(utcDay());
    await this.options.redis
      .multi()
      .hincrby(key, counter, 1)
      .expire(key, (USAGE_DAYS + 1) * 86_400)
      .exec();
  }

  private async recordFailure(reason: LeetifyFailureReason, status: number | null): Promise<void> {
    await this.options.redis.set(
      LAST_ERROR_KEY,
      JSON.stringify({ reason, status, at: new Date().toISOString() }),
      'EX',
      USAGE_DAYS * 86_400,
    );
  }

  private async cached<T>(
    key: string,
    ttlSeconds: number,
    force: boolean,
    load: () => Promise<T>,
  ): Promise<Cached<T>> {
    if (!this.configured) throw leetifyError('LEETIFY_NOT_CONFIGURED');
    const redisKey = `${CACHE_PREFIX}${key}`;
    if (!force) {
      const hit = await this.options.redis.get(redisKey);
      if (hit) {
        try {
          const parsed = JSON.parse(hit) as { fetchedAt: string; data: T };
          const ttl = await this.options.redis.pttl(redisKey);
          this.options.metrics.leetify.cacheHits += 1;
          await this.count('cacheHits');
          return {
            data: parsed.data,
            fetchedAt: parsed.fetchedAt,
            expiresAt: new Date(Date.now() + Math.max(0, ttl)).toISOString(),
          };
        } catch {
          await this.options.redis.del(redisKey);
        }
      }
    }
    const flightKey = `${force ? 'force:' : ''}${key}`;
    const running = this.inflight.get(flightKey);
    if (running) return running as Promise<Cached<T>>;
    const promise = (async () => {
      const data = await load();
      const fetchedAt = new Date();
      await this.options.redis.set(
        redisKey,
        JSON.stringify({ fetchedAt: fetchedAt.toISOString(), data }),
        'EX',
        ttlSeconds,
      );
      return {
        data,
        fetchedAt: fetchedAt.toISOString(),
        expiresAt: new Date(fetchedAt.getTime() + ttlSeconds * 1000).toISOString(),
      };
    })().finally(() => this.inflight.delete(flightKey));
    this.inflight.set(flightKey, promise);
    return promise;
  }

  private async acquire(): Promise<void> {
    const { redis, env } = this.options;
    const [cooldown, breaker] = await Promise.all([
      redis.pttl(COOLDOWN_KEY),
      redis.pttl(BREAKER_KEY),
    ]);
    if (cooldown > 0) throw leetifyError('LEETIFY_RATE_LIMITED', Math.ceil(cooldown / 1000));
    if (breaker > 0) throw leetifyError('LEETIFY_UNAVAILABLE', Math.ceil(breaker / 1000));
    const now = Date.now();
    const [allowed, minuteUsed] = (await redis.eval(
      BUDGET_SCRIPT,
      2,
      minuteKey(now),
      dayKey(now),
      env.LEETIFY_RATE_PER_MINUTE,
      env.LEETIFY_RATE_PER_DAY,
    )) as [number, number, number];
    if (allowed !== 1) {
      await this.count('budgetRefused');
      const minuteFull = minuteUsed >= env.LEETIFY_RATE_PER_MINUTE;
      const retryAfter = minuteFull
        ? 60 - Math.floor((now % 60_000) / 1000)
        : Math.ceil((86_400_000 - (now % 86_400_000)) / 1000);
      throw leetifyError('LEETIFY_BUDGET_EXHAUSTED', retryAfter);
    }
  }

  private async failure(
    endpoint: Endpoint,
    reason: LeetifyFailureReason,
    status: number | null,
    started: number,
    counter: UsageCounter = 'failures',
  ): Promise<never> {
    const { redis, logger, metrics } = this.options;
    metrics.leetify.failures += 1;
    await Promise.all([this.count(counter), this.recordFailure(reason, status)]);
    if (reason === 'LEETIFY_UNAVAILABLE') {
      const failures = await redis.incr(FAILURES_KEY);
      if (failures === 1) await redis.expire(FAILURES_KEY, 60);
      if (failures >= BREAKER_THRESHOLD) {
        await redis.set(BREAKER_KEY, '1', 'EX', BREAKER_SECONDS);
        await redis.del(FAILURES_KEY);
      }
    }
    // Ni identifiant, ni corps de réponse : seulement le point d'accès et le statut.
    logger.warn(
      { leetify: { endpoint, status, reason, durationMs: Date.now() - started } },
      'appel Leetify en échec',
    );
    throw leetifyError(reason);
  }

  private async call<S extends z.ZodType>(
    endpoint: Endpoint,
    path: string,
    schema: S | null,
    steamId?: string,
  ): Promise<z.infer<S>> {
    const { env, fetchImpl, redis, logger, metrics } = this.options;
    const key = env.LEETIFY_API_KEY;
    if (!key) throw leetifyError('LEETIFY_NOT_CONFIGURED');
    await this.acquire();

    const started = Date.now();
    metrics.leetify.calls += 1;
    await this.count('calls');
    let response: Response;
    try {
      response = await fetchImpl(`${env.LEETIFY_API_BASE_URL}${path}`, {
        headers: { accept: 'application/json', authorization: `Bearer ${key}` },
        redirect: 'error',
        signal: AbortSignal.timeout(env.LEETIFY_TIMEOUT_MS),
      });
    } catch {
      return this.failure(endpoint, 'LEETIFY_UNAVAILABLE', null, started);
    }

    if (response.status === 429) {
      const retryAfter = parseRetryAfter(response.headers.get('retry-after'));
      await redis.set(COOLDOWN_KEY, '1', 'EX', retryAfter);
      metrics.leetify.rateLimited += 1;
      await Promise.all([
        this.count('rateLimited'),
        this.recordFailure('LEETIFY_RATE_LIMITED', 429),
      ]);
      await response.body?.cancel().catch(() => undefined);
      logger.warn({ leetify: { endpoint, status: 429, retryAfter } }, 'Leetify : limite atteinte');
      throw leetifyError('LEETIFY_RATE_LIMITED', retryAfter);
    }
    if (response.status === 401 || response.status === 403) {
      await response.body?.cancel().catch(() => undefined);
      return this.failure(endpoint, 'LEETIFY_UNAUTHORIZED', response.status, started);
    }
    if (response.status === 404) {
      await response.body?.cancel().catch(() => undefined);
      // Donnée retirée ou devenue privée : rien ne doit rester en cache.
      if (steamId) await this.forgetPlayer(steamId);
      await this.count('notFound');
      throw leetifyError('LEETIFY_NO_DATA');
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return this.failure(endpoint, 'LEETIFY_UNAVAILABLE', response.status, started);
    }

    await redis.del(FAILURES_KEY);
    if (!schema) {
      await response.body?.cancel().catch(() => undefined);
      await this.count('success');
      return undefined as z.infer<S>;
    }
    let json: unknown;
    try {
      json = await response.json();
    } catch {
      return this.failure(
        endpoint,
        'LEETIFY_INVALID_RESPONSE',
        response.status,
        started,
        'invalid',
      );
    }
    const parsed = parseLeetify(schema, json);
    if (parsed.issues.length > 0) {
      // Chemins génériques et types seulement : aucune valeur reçue n'est journalisée.
      logger.warn(
        {
          leetify: {
            endpoint,
            accepted: parsed.success,
            issues: parsed.issues.slice(0, 20),
            ...(parsed.success ? {} : { blocking: parsed.blocking.slice(0, 20) }),
          },
        },
        parsed.success ? 'réponse Leetify partiellement ignorée' : 'réponse Leetify non conforme',
      );
    }
    if (!parsed.success) {
      return this.failure(
        endpoint,
        'LEETIFY_INVALID_RESPONSE',
        response.status,
        started,
        'invalid',
      );
    }
    await this.count('success');
    logger.debug(
      { leetify: { endpoint, status: response.status, durationMs: Date.now() - started } },
      'appel Leetify',
    );
    return parsed.data as z.infer<S>;
  }
}
