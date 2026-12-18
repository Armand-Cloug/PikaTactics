import type { Database, Prisma, StrategyStatus } from '@pika-tactics/database';
import {
  boardDocumentSchema,
  createDefaultDocument,
  type BoardDocument,
} from '@pika-tactics/tactical-engine';
import { teamRoleHas, type TeamRole } from '@pika-tactics/types';
import { strategyTagsSchema } from '@pika-tactics/validation';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ApiError, notFound } from '../../lib/errors';
import { requireAuth } from '../../middleware/guards';
import type { AuthContext } from '../auth/sessions.service';
import { displayNameOf } from '../users/users.schemas';

export const MAX_TEAM_STRATEGIES = 500;
export const MAX_PERSONAL_STRATEGIES = 200;

const DEFAULT_LAYER_NAMES = {
  fr: { players: 'Joueurs', utility: 'Utilitaires', notes: 'Annotations' },
  en: { players: 'Players', utility: 'Utility', notes: 'Notes' },
} as const;

export async function defaultDocumentFor(db: Database, userId: string): Promise<BoardDocument> {
  const preference = await db.userPreference.findUnique({ where: { userId } });
  return createDefaultDocument(DEFAULT_LAYER_NAMES[preference?.locale ?? 'fr']);
}

export const personSchema = z.object({ id: z.string(), name: z.string() }).nullable();

export const strategyPermissionsSchema = z.object({
  edit: z.boolean(),
  publish: z.boolean(),
  delete: z.boolean(),
  /** Consulter l'historique des versions (rôles qui peuvent modifier). */
  versions: z.boolean(),
});

export const strategySummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  mapSlug: z.string(),
  side: z.enum(['T', 'CT']),
  status: z.enum(['DRAFT', 'PUBLISHED']),
  tags: z.array(z.string()),
  revision: z.number().int(),
  scope: z.discriminatedUnion('type', [
    z.object({ type: z.literal('team'), slug: z.string(), name: z.string() }),
    z.object({ type: z.literal('personal') }),
  ]),
  author: personSchema,
  updatedBy: personSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const strategyDetailSchema = strategySummarySchema.extend({
  document: z.unknown(),
  permissions: strategyPermissionsSchema,
  /** Époque collaborative : le document temps réel est `strategy:<id>:<époque>`. */
  collabEpoch: z.number().int().min(0),
});

const personSelect = {
  select: { id: true, displayName: true, personaName: true, steamId64: true },
} as const;

export const strategyInclude = {
  team: { select: { slug: true, name: true } },
  author: personSelect,
  updatedBy: personSelect,
} satisfies Prisma.StrategyInclude;

export type StrategyRow = Prisma.StrategyGetPayload<{ include: typeof strategyInclude }>;
export const strategySummarySelect = {
  id: true,
  title: true,
  description: true,
  mapSlug: true,
  side: true,
  status: true,
  tags: true,
  revision: true,
  teamId: true,
  ownerId: true,
  createdAt: true,
  updatedAt: true,
  ...strategyInclude,
} satisfies Prisma.StrategySelect;
type SummaryRow = Prisma.StrategyGetPayload<{ select: typeof strategySummarySelect }>;

export function person(user: SummaryRow['author']) {
  return user ? { id: user.id, name: displayNameOf(user) } : null;
}

export function toSummary(row: SummaryRow) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    mapSlug: row.mapSlug,
    side: row.side,
    status: row.status,
    tags: strategyTagsSchema.catch([]).parse(row.tags),
    revision: row.revision,
    scope: row.team
      ? { type: 'team' as const, slug: row.team.slug, name: row.team.name }
      : { type: 'personal' as const },
    author: person(row.author),
    updatedBy: person(row.updatedBy),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Document stocké, revalidé à la lecture (jamais renvoyé s'il est corrompu). */
export function readDocument(value: unknown): BoardDocument | null {
  const parsed = boardDocumentSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export interface StrategyAccess {
  auth: AuthContext;
  strategy: StrategyRow;
  role: TeamRole | null;
  permissions: { edit: boolean; publish: boolean; delete: boolean; versions: boolean };
}

/**
 * Charge une stratégie et les droits de l'utilisateur. Introuvable (404)
 * pour toute personne qui ne peut pas la lire : stratégie personnelle d'un
 * autre utilisateur, équipe dont il n'est pas membre, ou rôle sans lecture.
 */
export async function loadStrategyAccess(
  app: FastifyInstance,
  request: FastifyRequest,
  id: string,
): Promise<StrategyAccess> {
  return resolveStrategyAccess(app, requireAuth(request), id);
}

/** Même contrôle pour une session déjà résolue (service collaboratif). */
export async function resolveStrategyAccess(
  app: FastifyInstance,
  auth: AuthContext,
  id: string,
): Promise<StrategyAccess> {
  const strategy = await app.db.strategy.findUnique({ where: { id }, include: strategyInclude });
  if (!strategy) throw notFound('Stratégie introuvable');

  if (strategy.ownerId) {
    if (strategy.ownerId !== auth.user.id) throw notFound('Stratégie introuvable');
    return {
      auth,
      strategy,
      role: null,
      permissions: { edit: true, publish: true, delete: true, versions: true },
    };
  }
  if (!strategy.teamId) throw notFound('Stratégie introuvable');
  const membership = await app.db.teamMember.findUnique({
    where: { teamId_userId: { teamId: strategy.teamId, userId: auth.user.id } },
  });
  if (!membership || !teamRoleHas(membership.role, 'team.strategies.view')) {
    throw notFound('Stratégie introuvable');
  }
  const canEdit = teamRoleHas(membership.role, 'team.strategies.edit');
  const canPublish = teamRoleHas(membership.role, 'team.strategies.publish');
  // Les brouillons ne sont visibles que des rôles qui peuvent les modifier.
  if (strategy.status === 'DRAFT' && !canEdit) throw notFound('Stratégie introuvable');
  // Une stratégie publiée engage l'équipe : la modifier ou la supprimer exige
  // le droit de publication.
  const published = strategy.status === 'PUBLISHED';
  const modify = published ? canPublish : canEdit;
  return {
    auth,
    strategy,
    role: membership.role,
    permissions: { edit: modify, publish: canPublish, delete: modify, versions: canEdit },
  };
}

/** Réponse détaillée : document revalidé (jamais renvoyé s'il est corrompu). */
export function toDetail(access: StrategyAccess) {
  const document = readDocument(access.strategy.document);
  if (!document) {
    throw new ApiError('INTERNAL_ERROR', 'Document de stratégie illisible');
  }
  return {
    ...toSummary(access.strategy),
    document,
    permissions: access.permissions,
    collabEpoch: access.strategy.collabEpoch,
  };
}

export function statusAudit(previous: StrategyStatus, next: StrategyStatus | undefined) {
  if (!next || next === previous) return null;
  return next === 'PUBLISHED' ? ('strategy.publish' as const) : ('strategy.unpublish' as const);
}
