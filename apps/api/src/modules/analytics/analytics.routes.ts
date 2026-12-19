import { idSchema, slugSchema } from '@pika-tactics/validation';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ApiError, notFound } from '../../lib/errors';
import { requireAuth, requireTeamPermission } from '../../middleware/guards';
import { displayNameOf } from '../users/users.schemas';
import {
  matchesResponseSchema,
  matchResponseSchema,
  profileResponseSchema,
  resolveSubject,
  sourceOf,
  teamAnalyticsResponseSchema,
  type AnalyticsSubject,
} from './analytics.service';
import { isLeetifyError, leetifyError } from './leetify.client';
import { leetifyGameIdSchema, RANK_KEYS, type LeetifyProfile } from './leetify.schemas';

type Ranks = NonNullable<LeetifyProfile['ranks']>;
/** Classements sans le détail par carte (page d'équipe). */
function pickRanks(ranks: Ranks) {
  return Object.fromEntries(RANK_KEYS.map((key) => [key, ranks[key] ?? null])) as Record<
    (typeof RANK_KEYS)[number],
    number | null
  >;
}

const userParam = z.object({ userId: z.union([z.literal('me'), idSchema]) });
/** Limite par client des routes adossées à Leetify (le budget global reste prioritaire). */
const READ_LIMIT = { rateLimit: { max: 60, timeWindow: '1 minute' } };
/** Nombre maximal de profils chargés pour une page d'équipe (budget Leetify). */
export const TEAM_ANALYTICS_MAX_MEMBERS = 15;

export async function analyticsRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/status',
    {
      schema: {
        tags: ['analytics'],
        summary: 'État de l’intégration Leetify et consentement de partage',
        response: {
          200: z.object({ configured: z.boolean(), shareWithTeams: z.boolean() }),
        },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const preference = await app.db.userPreference.findUnique({
        where: { userId: auth.user.id },
        select: { shareLeetifyWithTeams: true },
      });
      return {
        configured: app.leetify.configured,
        shareWithTeams: preference?.shareLeetifyWithTeams ?? false,
      };
    },
  );

  app.get(
    '/players/:userId',
    {
      config: READ_LIMIT,
      schema: {
        tags: ['analytics'],
        summary: 'Profil Leetify (soi-même ou coéquipier ayant activé le partage)',
        params: userParam,
        response: { 200: profileResponseSchema },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const subject = await resolveSubject(app, auth.user.id, request.params.userId);
      const cached = await app.leetify.profile(subject.steamId64);
      return { subject, source: sourceOf(cached), profile: cached.data };
    },
  );

  app.get(
    '/players/:userId/matches',
    {
      config: READ_LIMIT,
      schema: {
        tags: ['analytics'],
        summary: 'Historique des matchs Leetify (ligne du joueur)',
        params: userParam,
        response: { 200: matchesResponseSchema },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const subject = await resolveSubject(app, auth.user.id, request.params.userId);
      const cached = await app.leetify.matches(subject.steamId64);
      return { subject, source: sourceOf(cached), matches: cached.data };
    },
  );

  app.get(
    '/players/:userId/matches/:gameId',
    {
      config: READ_LIMIT,
      schema: {
        tags: ['analytics'],
        summary: 'Détail d’un match Leetify figurant dans l’historique du joueur',
        params: userParam.extend({ gameId: leetifyGameIdSchema }),
        response: { 200: matchResponseSchema },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const subject = await resolveSubject(app, auth.user.id, request.params.userId);
      await assertMatchOfSubject(app, subject, request.params.gameId);
      const cached = await app.leetify.match(request.params.gameId);
      return { subject, source: sourceOf(cached), match: cached.data };
    },
  );

  app.post(
    '/me/refresh',
    {
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
      schema: {
        tags: ['analytics'],
        summary: 'Rafraîchir son profil Leetify (délai minimal entre deux demandes)',
        response: { 200: profileResponseSchema },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const subject = await resolveSubject(app, auth.user.id, 'me');
      if (!app.leetify.configured) throw leetifyError('LEETIFY_NOT_CONFIGURED');
      const throttleKey = `pika:leetify:r:${auth.user.id}`;
      const minimum = app.env.LEETIFY_MIN_REFRESH_SECONDS;
      const acquired = await app.redis.set(throttleKey, '1', 'EX', minimum, 'NX');
      if (acquired !== 'OK') {
        const ttl = await app.redis.ttl(throttleKey);
        throw new ApiError('RATE_LIMITED', 'Rafraîchissement déjà demandé récemment.', {
          retryAfterSeconds: Math.max(1, ttl),
        });
      }
      const cached = await app.leetify.profile(subject.steamId64, { force: true });
      // L'historique sera relu à la prochaine consultation.
      await app.redis.del(`pika:leetify:c:matches:${subject.steamId64}`);
      return { subject, source: sourceOf(cached), profile: cached.data };
    },
  );
}

/** Un match n'est servi que s'il figure dans l'historique du joueur résolu. */
async function assertMatchOfSubject(
  app: FastifyInstance,
  subject: AnalyticsSubject,
  gameId: string,
): Promise<void> {
  const history = await app.leetify.matches(subject.steamId64).catch((error: unknown) => {
    if (isLeetifyError(error, 'LEETIFY_NO_DATA')) throw notFound('Match introuvable');
    throw error;
  });
  if (history.data.some((match) => match.id === gameId)) return;
  const profile = await app.leetify.profile(subject.steamId64).catch(() => null);
  if (profile?.data.recent_matches?.some((match) => match.id === gameId)) return;
  throw notFound('Match introuvable');
}

export async function teamAnalyticsRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/',
    {
      config: READ_LIMIT,
      schema: {
        tags: ['analytics'],
        summary: 'Statistiques Leetify des membres ayant activé le partage',
        params: z.object({ slug: slugSchema }),
        response: { 200: teamAnalyticsResponseSchema },
      },
    },
    async (request) => {
      const { auth, team } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.members.view',
      );
      const members = await app.db.teamMember.findMany({
        where: { teamId: team.id, user: { bannedAt: null } },
        orderBy: { joinedAt: 'asc' },
        include: {
          user: { include: { preference: { select: { shareLeetifyWithTeams: true } } } },
        },
      });
      const configured = app.leetify.configured;
      const sharing = members.filter((member) => member.user.preference?.shareLeetifyWithTeams);
      const loadable = new Set(sharing.slice(0, TEAM_ANALYTICS_MAX_MEMBERS).map((m) => m.userId));

      const results = await mapLimit(members, 3, async (member) => {
        const user = member.user;
        const base = {
          user: { id: user.id, name: displayNameOf(user), avatarUrl: user.avatarUrl },
          self: user.id === auth.user.id,
        };
        if (!user.preference?.shareLeetifyWithTeams)
          return { ...base, status: 'not_shared' as const, summary: null };
        if (!configured || !loadable.has(user.id))
          return { ...base, status: 'unavailable' as const, summary: null };
        try {
          const cached = await app.leetify.profile(user.steamId64);
          const profile = cached.data;
          return {
            ...base,
            status: 'ok' as const,
            summary: {
              name: profile.name,
              steam64Id: profile.steam64_id,
              winrate: profile.winrate,
              totalMatches: profile.total_matches,
              ranks: profile.ranks ? pickRanks(profile.ranks) : null,
              rating: profile.rating ?? null,
              fetchedAt: cached.fetchedAt,
              expiresAt: cached.expiresAt,
            },
          };
        } catch (error) {
          if (isLeetifyError(error, 'LEETIFY_NO_DATA'))
            return { ...base, status: 'no_data' as const, summary: null };
          if (isLeetifyError(error))
            return { ...base, status: 'unavailable' as const, summary: null };
          throw error;
        }
      });
      return { configured, members: results, truncated: sharing.length > loadable.size };
    },
  );
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await run(items[index] as T);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
