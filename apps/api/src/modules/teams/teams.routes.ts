import {
  IN_GAME_ROLES,
  TEAM_PERMISSIONS,
  TEAM_ROLES,
  teamPermissionsFor,
} from '@pika-tactics/types';
import { createTeamSchema, slugSchema, updateTeamSchema } from '@pika-tactics/validation';
import { Prisma } from '@pika-tactics/database';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { writeAudit } from '../../lib/audit';
import { ApiError, conflict } from '../../lib/errors';
import { requireAuth, requireTeamPermission } from '../../middleware/guards';
import { displayNameOf, userSummarySchema } from '../users/users.schemas';

const MAX_TEAMS_PER_USER = 20;

const teamSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  tag: z.string().nullable(),
  description: z.string().nullable(),
  createdAt: z.iso.datetime(),
  memberCount: z.number().int(),
  myRole: z.enum(TEAM_ROLES),
  myPermissions: z.array(z.enum(TEAM_PERMISSIONS)),
});

const memberSchema = z.object({
  id: z.string(),
  role: z.enum(TEAM_ROLES),
  inGameRoles: z.array(z.enum(IN_GAME_ROLES)),
  joinedAt: z.iso.datetime(),
  user: userSummarySchema,
});

const slugParams = z.object({ slug: slugSchema });
const inGameRolesSchema = z.array(z.enum(IN_GAME_ROLES)).catch([]);

type TeamRow = Prisma.TeamGetPayload<{ include: { _count: { select: { members: true } } } }>;

function toTeam(team: TeamRow, role: (typeof TEAM_ROLES)[number]) {
  return {
    id: team.id,
    slug: team.slug,
    name: team.name,
    tag: team.tag,
    description: team.description,
    createdAt: team.createdAt.toISOString(),
    memberCount: team._count.members,
    myRole: role,
    myPermissions: teamPermissionsFor(role),
  };
}

export async function teamsRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/',
    {
      schema: {
        tags: ['teams'],
        summary: 'Équipes de l’utilisateur connecté',
        response: { 200: z.object({ teams: z.array(teamSchema) }) },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const memberships = await app.db.teamMember.findMany({
        where: { userId: auth.user.id },
        include: { team: { include: { _count: { select: { members: true } } } } },
        orderBy: { joinedAt: 'asc' },
      });
      return { teams: memberships.map((membership) => toTeam(membership.team, membership.role)) };
    },
  );

  app.post(
    '/',
    {
      config: { rateLimit: { max: 10, timeWindow: '1 hour' } },
      schema: {
        tags: ['teams'],
        summary: 'Créer une équipe (le créateur devient OWNER)',
        body: createTeamSchema,
        response: { 201: teamSchema },
      },
    },
    async (request, reply) => {
      const auth = requireAuth(request);
      const count = await app.db.teamMember.count({ where: { userId: auth.user.id } });
      if (count >= MAX_TEAMS_PER_USER) {
        throw new ApiError('CONFLICT', `Limite de ${MAX_TEAMS_PER_USER} équipes atteinte`);
      }
      try {
        const team = await app.db.$transaction(async (tx) => {
          const created = await tx.team.create({
            data: {
              slug: request.body.slug,
              name: request.body.name,
              tag: request.body.tag ?? null,
              description: request.body.description || null,
              members: { create: { userId: auth.user.id, role: 'OWNER', inGameRoles: [] } },
            },
            include: { _count: { select: { members: true } } },
          });
          await writeAudit(tx, {
            actorId: auth.user.id,
            action: 'team.create',
            targetType: 'team',
            targetId: created.id,
            requestId: request.id,
          });
          return created;
        });
        return reply.status(201).send(toTeam(team, 'OWNER'));
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw conflict('Cet identifiant d’équipe est déjà utilisé');
        }
        throw error;
      }
    },
  );

  app.get(
    '/:slug',
    {
      schema: {
        tags: ['teams'],
        summary: 'Détail d’une équipe (membres uniquement)',
        params: slugParams,
        response: { 200: teamSchema },
      },
    },
    async (request) => {
      const { membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.view',
      );
      const team = await app.db.team.findUniqueOrThrow({
        where: { id: membership.teamId },
        include: { _count: { select: { members: true } } },
      });
      return toTeam(team, membership.role);
    },
  );

  app.patch(
    '/:slug',
    {
      schema: {
        tags: ['teams'],
        summary: 'Modifier l’identité de l’équipe',
        params: slugParams,
        body: updateTeamSchema,
        response: { 200: teamSchema },
      },
    },
    async (request) => {
      const { auth, membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.update',
      );
      const team = await app.db.$transaction(async (tx) => {
        const updated = await tx.team.update({
          where: { id: membership.teamId },
          data: {
            ...(request.body.name !== undefined ? { name: request.body.name } : {}),
            ...(request.body.tag !== undefined ? { tag: request.body.tag } : {}),
            ...(request.body.description !== undefined
              ? { description: request.body.description || null }
              : {}),
          },
          include: { _count: { select: { members: true } } },
        });
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'team.update',
          targetType: 'team',
          targetId: updated.id,
          metadata: { fields: Object.keys(request.body) },
          requestId: request.id,
        });
        return updated;
      });
      return toTeam(team, membership.role);
    },
  );

  app.delete(
    '/:slug',
    { schema: { tags: ['teams'], summary: 'Supprimer l’équipe (OWNER)', params: slugParams } },
    async (request, reply) => {
      const { auth, membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.delete',
      );
      await app.db.$transaction(async (tx) => {
        await tx.team.delete({ where: { id: membership.teamId } });
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'team.delete',
          targetType: 'team',
          targetId: membership.teamId,
          metadata: { slug: request.params.slug },
          requestId: request.id,
        });
      });
      return reply.status(204).send();
    },
  );

  app.get(
    '/:slug/members',
    {
      schema: {
        tags: ['teams'],
        summary: 'Membres de l’équipe',
        params: slugParams,
        response: { 200: z.object({ members: z.array(memberSchema) }) },
      },
    },
    async (request) => {
      const { membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.members.view',
      );
      const members = await app.db.teamMember.findMany({
        where: { teamId: membership.teamId },
        include: {
          user: {
            select: {
              id: true,
              steamId64: true,
              displayName: true,
              personaName: true,
              avatarUrl: true,
            },
          },
        },
        orderBy: { joinedAt: 'asc' },
      });
      return {
        members: members.map((member) => ({
          id: member.id,
          role: member.role,
          inGameRoles: inGameRolesSchema.parse(member.inGameRoles),
          joinedAt: member.joinedAt.toISOString(),
          user: {
            id: member.user.id,
            steamId64: member.user.steamId64,
            name: displayNameOf(member.user),
            avatarUrl: member.user.avatarUrl,
          },
        })),
      };
    },
  );

  app.delete(
    '/:slug/members/me',
    {
      schema: {
        tags: ['teams'],
        summary: 'Quitter l’équipe (impossible pour l’OWNER)',
        params: slugParams,
      },
    },
    async (request, reply) => {
      const { auth, membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.view',
      );
      if (membership.role === 'OWNER') {
        throw conflict('Le propriétaire doit transférer la propriété ou supprimer l’équipe');
      }
      await app.db.$transaction(async (tx) => {
        await tx.teamMember.delete({ where: { id: membership.id } });
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'team.member.leave',
          targetType: 'team',
          targetId: membership.teamId,
          requestId: request.id,
        });
      });
      return reply.status(204).send();
    },
  );
}
