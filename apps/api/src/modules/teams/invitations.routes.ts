import { Prisma } from '@pika-tactics/database';
import { canAssignTeamRole, TEAM_ROLES } from '@pika-tactics/types';
import {
  createInvitationSchema,
  idSchema,
  invitationTokenBodySchema,
  slugSchema,
  TEAM_LIMITS,
} from '@pika-tactics/validation';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { writeAudit } from '../../lib/audit';
import { generateToken, hmacSha256 } from '../../lib/crypto';
import { conflict, forbidden, notFound } from '../../lib/errors';
import { requireAuth, requireTeamPermission } from '../../middleware/guards';
import { personSchema } from '../strategies/strategies.service';
import { displayNameOf } from '../users/users.schemas';

/**
 * Invitations par lien (v0.4, ADR 0015). Le jeton (256 bits) n'est montré
 * qu'une fois, à la création ; seule son empreinte HMAC est stockée. Le jeton
 * circule dans le corps des requêtes, jamais dans un chemin d'URL d'API (les
 * journaux enregistrent les chemins). Toute invitation inutilisable (inconnue,
 * expirée, révoquée, épuisée, réservée à un autre compte) donne la même 404.
 */

const MAX_TEAMS_PER_USER = 20;
const INVALID = 'Invitation invalide ou expirée';

const invitationStatus = ['active', 'expired', 'revoked', 'used'] as const;
const invitationSchema = z.object({
  id: z.string(),
  role: z.enum(TEAM_ROLES),
  steamId64: z.string().nullable(),
  maxUses: z.number().int(),
  uses: z.number().int(),
  expiresAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
  createdBy: personSchema,
  status: z.enum(invitationStatus),
});

type InvitationRow = Prisma.TeamInvitationGetPayload<{
  include: {
    createdBy: { select: { id: true; displayName: true; personaName: true; steamId64: true } };
  };
}>;

function statusOf(row: Pick<InvitationRow, 'revokedAt' | 'expiresAt' | 'uses' | 'maxUses'>) {
  if (row.revokedAt) return 'revoked' as const;
  if (row.uses >= row.maxUses) return 'used' as const;
  if (row.expiresAt.getTime() <= Date.now()) return 'expired' as const;
  return 'active' as const;
}

function toInvitation(row: InvitationRow) {
  return {
    id: row.id,
    role: row.role,
    steamId64: row.steamId64,
    maxUses: row.maxUses,
    uses: row.uses,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    createdBy: row.createdBy ? { id: row.createdBy.id, name: displayNameOf(row.createdBy) } : null,
    status: statusOf(row),
  };
}

const createdBySelect = {
  createdBy: { select: { id: true, displayName: true, personaName: true, steamId64: true } },
} as const;

const activeWhere = () => ({
  revokedAt: null,
  expiresAt: { gt: new Date() },
});

/** Routes de gestion, sous `/api/v1/teams`. */
export async function teamInvitationsRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const slugParams = z.object({ slug: slugSchema });

  app.get(
    '/:slug/invitations',
    {
      schema: {
        tags: ['teams'],
        summary: 'Invitations actives et des 30 derniers jours',
        params: slugParams,
        response: { 200: z.object({ invitations: z.array(invitationSchema) }) },
      },
    },
    async (request) => {
      const { membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.invitations.manage',
      );
      const since = new Date(Date.now() - 30 * 24 * 3600 * 1000);
      const rows = await app.db.teamInvitation.findMany({
        where: { teamId: membership.teamId, createdAt: { gte: since } },
        include: createdBySelect,
        orderBy: { createdAt: 'desc' },
        take: 50,
      });
      return { invitations: rows.map(toInvitation) };
    },
  );

  app.post(
    '/:slug/invitations',
    {
      config: { rateLimit: { max: 30, timeWindow: '1 hour' } },
      schema: {
        tags: ['teams'],
        summary: 'Créer une invitation (le lien n’est renvoyé qu’une fois)',
        params: slugParams,
        body: createInvitationSchema,
        response: { 201: z.object({ invitation: invitationSchema, token: z.string() }) },
      },
    },
    async (request, reply) => {
      const { auth, membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.invitations.manage',
      );
      const { role, expiresInHours, maxUses, steamId64 } = request.body;
      if (!canAssignTeamRole(membership.role, role)) {
        throw forbidden('Vous ne pouvez pas inviter avec ce rôle');
      }
      if (steamId64) {
        const already = await app.db.teamMember.count({
          where: { teamId: membership.teamId, user: { steamId64 } },
        });
        if (already) throw conflict('Ce compte est déjà membre de l’équipe');
      }
      const token = generateToken(32);
      const created = await app.db.$transaction(async (tx) => {
        const active = await tx.teamInvitation.count({
          where: { teamId: membership.teamId, ...activeWhere() },
        });
        if (active >= TEAM_LIMITS.activeInvitations) {
          throw conflict(`Limite de ${TEAM_LIMITS.activeInvitations} invitations actives atteinte`);
        }
        const row = await tx.teamInvitation.create({
          data: {
            teamId: membership.teamId,
            tokenHash: hmacSha256(app.env.SESSION_SECRET, `invitation:${token}`),
            role,
            steamId64: steamId64 ?? null,
            maxUses,
            expiresAt: new Date(Date.now() + expiresInHours * 3600 * 1000),
            createdById: auth.user.id,
          },
          include: createdBySelect,
        });
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'team.invitation.create',
          targetType: 'team',
          targetId: membership.teamId,
          metadata: {
            invitationId: row.id,
            role,
            maxUses,
            expiresInHours,
            restricted: !!steamId64,
          },
          requestId: request.id,
        });
        return row;
      });
      return reply.status(201).send({ invitation: toInvitation(created), token });
    },
  );

  app.delete(
    '/:slug/invitations/:invitationId',
    {
      schema: {
        tags: ['teams'],
        summary: 'Révoquer une invitation',
        params: z.object({ slug: slugSchema, invitationId: idSchema }),
      },
    },
    async (request, reply) => {
      const { auth, membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.invitations.manage',
      );
      await app.db.$transaction(async (tx) => {
        const result = await tx.teamInvitation.updateMany({
          where: { id: request.params.invitationId, teamId: membership.teamId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        if (result.count === 0) {
          const exists = await tx.teamInvitation.count({
            where: { id: request.params.invitationId, teamId: membership.teamId },
          });
          if (!exists) throw notFound('Invitation introuvable');
          return;
        }
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'team.invitation.revoke',
          targetType: 'team',
          targetId: membership.teamId,
          metadata: { invitationId: request.params.invitationId },
          requestId: request.id,
        });
      });
      return reply.status(204).send();
    },
  );
}

/** Routes de la personne invitée, sous `/api/v1/invitations`. */
export async function invitationsRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  async function usable(token: string, steamId64: string) {
    const invitation = await app.db.teamInvitation.findUnique({
      where: { tokenHash: hmacSha256(app.env.SESSION_SECRET, `invitation:${token}`) },
      include: { team: { include: { _count: { select: { members: true } } } } },
    });
    if (
      !invitation ||
      statusOf(invitation) !== 'active' ||
      (invitation.steamId64 !== null && invitation.steamId64 !== steamId64)
    ) {
      throw notFound(INVALID);
    }
    return invitation;
  }

  app.post(
    '/preview',
    {
      config: { rateLimit: { max: 30, timeWindow: '10 minutes' } },
      schema: {
        tags: ['teams'],
        summary: 'Aperçu d’une invitation (équipe, rôle, expiration)',
        body: invitationTokenBodySchema,
        response: {
          200: z.object({
            team: z.object({
              name: z.string(),
              tag: z.string().nullable(),
              memberCount: z.number().int(),
              /** Renseigné seulement pour un membre (lien vers l'équipe). */
              slug: z.string().nullable(),
            }),
            role: z.enum(TEAM_ROLES),
            expiresAt: z.iso.datetime(),
            alreadyMember: z.boolean(),
          }),
        },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const invitation = await usable(request.body.token, auth.user.steamId64);
      const member = await app.db.teamMember.count({
        where: { teamId: invitation.teamId, userId: auth.user.id },
      });
      return {
        team: {
          name: invitation.team.name,
          tag: invitation.team.tag,
          memberCount: invitation.team._count.members,
          slug: member ? invitation.team.slug : null,
        },
        role: invitation.role,
        expiresAt: invitation.expiresAt.toISOString(),
        alreadyMember: member > 0,
      };
    },
  );

  app.post(
    '/accept',
    {
      config: { rateLimit: { max: 20, timeWindow: '10 minutes' } },
      schema: {
        tags: ['teams'],
        summary: 'Accepter une invitation',
        body: invitationTokenBodySchema,
        response: { 200: z.object({ team: z.object({ slug: z.string(), name: z.string() }) }) },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const invitation = await usable(request.body.token, auth.user.steamId64);
      try {
        await app.db.$transaction(async (tx) => {
          const [already, teams, members] = await Promise.all([
            tx.teamMember.count({ where: { teamId: invitation.teamId, userId: auth.user.id } }),
            tx.teamMember.count({ where: { userId: auth.user.id } }),
            tx.teamMember.count({ where: { teamId: invitation.teamId } }),
          ]);
          if (already) throw conflict('Vous êtes déjà membre de cette équipe');
          if (teams >= MAX_TEAMS_PER_USER) {
            throw conflict(`Limite de ${MAX_TEAMS_PER_USER} équipes atteinte`);
          }
          if (members >= TEAM_LIMITS.members) {
            throw conflict(`L’équipe a atteint ${TEAM_LIMITS.members} membres`);
          }
          // Consommation atomique : une utilisation de trop ne passe pas.
          const consumed = await tx.teamInvitation.updateMany({
            where: {
              id: invitation.id,
              ...activeWhere(),
              uses: { lt: tx.teamInvitation.fields.maxUses },
            },
            data: { uses: { increment: 1 } },
          });
          if (consumed.count !== 1) throw notFound(INVALID);
          await tx.teamMember.create({
            data: {
              teamId: invitation.teamId,
              userId: auth.user.id,
              role: invitation.role,
              inGameRoles: [],
            },
          });
          await writeAudit(tx, {
            actorId: auth.user.id,
            action: 'team.invitation.accept',
            targetType: 'team',
            targetId: invitation.teamId,
            metadata: { invitationId: invitation.id, role: invitation.role },
            requestId: request.id,
          });
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw conflict('Vous êtes déjà membre de cette équipe');
        }
        throw error;
      }
      return { team: { slug: invitation.team.slug, name: invitation.team.name } };
    },
  );
}
