import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { notFound } from '../../lib/errors';
import { displayNameOf } from '../users/users.schemas';
import {
  compactMatchSchema,
  leetifyMatchSchema,
  leetifyProfileSchema,
  leetifyRanksSchema,
  leetifyRatingSchema,
} from './leetify.schemas';
import type { Cached } from './leetify.client';

/** Joueur dont on affiche les données : soi-même ou un coéquipier consentant. */
export interface AnalyticsSubject {
  userId: string;
  steamId64: string;
  name: string;
  avatarUrl: string | null;
  self: boolean;
}

export const subjectSchema = z.object({
  userId: z.string(),
  steamId64: z.string(),
  name: z.string(),
  avatarUrl: z.string().nullable(),
  self: z.boolean(),
});

/** Provenance affichée avec chaque donnée Leetify (fraîcheur et expiration du cache). */
export const sourceSchema = z.object({
  provider: z.literal('leetify'),
  fetchedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
});

export function sourceOf(cached: Cached<unknown>) {
  return {
    provider: 'leetify' as const,
    fetchedAt: cached.fetchedAt,
    expiresAt: cached.expiresAt,
  };
}

export const profileResponseSchema = z.object({
  subject: subjectSchema,
  source: sourceSchema,
  profile: leetifyProfileSchema,
});

export const matchesResponseSchema = z.object({
  subject: subjectSchema,
  source: sourceSchema,
  matches: z.array(compactMatchSchema),
});

export const matchResponseSchema = z.object({
  subject: subjectSchema,
  source: sourceSchema,
  match: leetifyMatchSchema,
});

export const teamMemberAnalyticsSchema = z.object({
  user: z.object({ id: z.string(), name: z.string(), avatarUrl: z.string().nullable() }),
  self: z.boolean(),
  status: z.enum(['ok', 'not_shared', 'no_data', 'unavailable']),
  summary: z
    .object({
      name: z.string().nullable().optional(),
      steam64Id: z.string(),
      winrate: z.number().nullable().optional(),
      totalMatches: z.number().nullable().optional(),
      ranks: leetifyRanksSchema.omit({ competitive: true }).nullable(),
      rating: leetifyRatingSchema.nullable(),
      fetchedAt: z.iso.datetime(),
      expiresAt: z.iso.datetime(),
    })
    .nullable(),
});

export const teamAnalyticsResponseSchema = z.object({
  configured: z.boolean(),
  members: z.array(teamMemberAnalyticsSchema),
  /** Membres au-delà de la limite d'appels par page (non chargés). */
  truncated: z.boolean(),
});

/**
 * Résout le joueur demandé. `me` = l'utilisateur connecté ; un autre
 * utilisateur n'est visible que s'il partage une équipe avec le demandeur
 * ET a activé le partage de ses statistiques Leetify. Sinon : 404 (on ne
 * révèle ni l'existence du compte ni son choix de confidentialité).
 */
export async function resolveSubject(
  app: FastifyInstance,
  viewerId: string,
  userId: string,
): Promise<AnalyticsSubject> {
  const self = userId === 'me' || userId === viewerId;
  const id = self ? viewerId : userId;
  const user = await app.db.user.findUnique({
    where: { id },
    include: { preference: { select: { shareLeetifyWithTeams: true } } },
  });
  if (!user || (!self && user.bannedAt)) throw notFound('Joueur introuvable');
  if (!self) {
    if (!user.preference?.shareLeetifyWithTeams) throw notFound('Joueur introuvable');
    const shared = await app.db.teamMember.findFirst({
      where: { userId: id, team: { members: { some: { userId: viewerId } } } },
      select: { id: true },
    });
    if (!shared) throw notFound('Joueur introuvable');
  }
  return {
    userId: user.id,
    steamId64: user.steamId64,
    name: displayNameOf(user),
    avatarUrl: user.avatarUrl,
    self,
  };
}
