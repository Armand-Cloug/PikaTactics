import {
  canAssignTeamRole,
  canManageMember,
  IN_GAME_ROLES,
  TEAM_PERMISSIONS,
  TEAM_ROLES,
  teamPermissionsFor,
  teamRoleHas,
} from '@pika-tactics/types';
import {
  createTeamSchema,
  idSchema,
  slugSchema,
  transferOwnershipSchema,
  updateMemberSchema,
  updateTeamSchema,
} from '@pika-tactics/validation';
import { Prisma } from '@pika-tactics/database';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { writeAudit } from '../../lib/audit';
import { ApiError, conflict, forbidden, notFound } from '../../lib/errors';
import { requireAuth, requireTeamPermission } from '../../middleware/guards';
import { lineupMediaStore, mediaKeysOf, removeMediaFiles } from '../lineups/lineups.service';
import { displayNameOf, userSummarySchema } from '../users/users.schemas';

const MAX_TEAMS_PER_USER = 20;

export const teamSchema = z.object({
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

export const memberSchema = z.object({
  id: z.string(),
  role: z.enum(TEAM_ROLES),
  inGameRoles: z.array(z.enum(IN_GAME_ROLES)),
  joinedAt: z.iso.datetime(),
  user: userSummarySchema,
});

const slugParams = z.object({ slug: slugSchema });
const memberParams = z.object({ slug: slugSchema, memberId: idSchema });
export const inGameRolesSchema = z.array(z.enum(IN_GAME_ROLES)).catch([]);

export const memberUserSelect = {
  id: true,
  steamId64: true,
  displayName: true,
  personaName: true,
  avatarUrl: true,
} as const;

type MemberRow = Prisma.TeamMemberGetPayload<{
  include: { user: { select: typeof memberUserSelect } };
}>;

export function toMember(member: MemberRow) {
  return {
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
  };
}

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
      const mediaKeys = await mediaKeysOf(app.db, { teamId: membership.teamId });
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
      app.collab.revalidate();
      await removeMediaFiles(lineupMediaStore(app.env.ASSETS_DIR), mediaKeys, request.log);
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
        include: { user: { select: memberUserSelect } },
        orderBy: { joinedAt: 'asc' },
      });
      return { members: members.map(toMember) };
    },
  );

  /**
   * Modifier un membre. Rôle : permission de gestion des membres, rang
   * strictement supérieur à l'ancien et au nouveau rôle, jamais soi-même.
   * Rôles in-game : soi-même, ou permission de gérer les rosters.
   */
  app.patch(
    '/:slug/members/:memberId',
    {
      schema: {
        tags: ['teams'],
        summary: 'Modifier le rôle d’équipe ou les rôles in-game d’un membre',
        params: memberParams,
        body: updateMemberSchema,
        response: { 200: memberSchema },
      },
    },
    async (request) => {
      const { auth, membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.members.view',
      );
      const target = await app.db.teamMember.findFirst({
        where: { id: request.params.memberId, teamId: membership.teamId },
      });
      if (!target) throw notFound('Membre introuvable');
      const self = target.id === membership.id;
      const { role, inGameRoles } = request.body;
      if (role !== undefined && role !== target.role) {
        if (self) throw forbidden('Vous ne pouvez pas modifier votre propre rôle');
        if (
          !canManageMember(membership.role, target.role) ||
          !canAssignTeamRole(membership.role, role)
        ) {
          throw forbidden();
        }
      }
      if (
        inGameRoles !== undefined &&
        !self &&
        !teamRoleHas(membership.role, 'team.rosters.manage')
      ) {
        throw forbidden();
      }
      const updated = await app.db.$transaction(async (tx) => {
        const row = await tx.teamMember.update({
          where: { id: target.id },
          data: {
            ...(role !== undefined ? { role } : {}),
            ...(inGameRoles !== undefined ? { inGameRoles } : {}),
          },
          include: { user: { select: memberUserSelect } },
        });
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'team.member.update',
          targetType: 'team',
          targetId: membership.teamId,
          metadata: {
            memberId: target.id,
            ...(role !== undefined ? { from: target.role, role } : {}),
            ...(inGameRoles !== undefined ? { inGameRoles } : {}),
          },
          requestId: request.id,
        });
        return row;
      });
      app.collab.revalidate();
      return toMember(updated);
    },
  );

  app.delete(
    '/:slug/members/:memberId',
    {
      schema: {
        tags: ['teams'],
        summary: 'Retirer un membre (rang strictement supérieur requis)',
        params: memberParams,
      },
    },
    async (request, reply) => {
      const { auth, membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.members.manage',
      );
      const target = await app.db.teamMember.findFirst({
        where: { id: request.params.memberId, teamId: membership.teamId },
      });
      if (!target) throw notFound('Membre introuvable');
      if (target.id === membership.id) {
        throw forbidden('Pour partir, utilisez « Quitter l’équipe »');
      }
      if (!canManageMember(membership.role, target.role)) throw forbidden();
      await app.db.$transaction(async (tx) => {
        await tx.teamMember.delete({ where: { id: target.id } });
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'team.member.remove',
          targetType: 'team',
          targetId: membership.teamId,
          metadata: { memberId: target.id, role: target.role },
          requestId: request.id,
        });
      });
      app.collab.revalidate();
      return reply.status(204).send();
    },
  );

  /** Transfert de propriété : le nouveau propriétaire est un membre, l'ancien devient MANAGER. */
  app.post(
    '/:slug/ownership',
    {
      config: { rateLimit: { max: 10, timeWindow: '1 hour' } },
      schema: {
        tags: ['teams'],
        summary: 'Transférer la propriété (OWNER, confirmation par l’identifiant de l’équipe)',
        params: slugParams,
        body: transferOwnershipSchema,
        response: { 200: teamSchema },
      },
    },
    async (request) => {
      const { auth, membership, team } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.ownership.transfer',
      );
      if (request.body.confirmation !== team.slug) {
        throw new ApiError('VALIDATION_FAILED', 'Confirmation incorrecte');
      }
      const target = await app.db.teamMember.findFirst({
        where: { id: request.body.memberId, teamId: membership.teamId },
      });
      if (!target) throw notFound('Membre introuvable');
      if (target.id === membership.id) throw conflict('Vous êtes déjà propriétaire');
      const updated = await app.db.$transaction(async (tx) => {
        // Invariant : un seul OWNER. L'ancien propriétaire doit l'être encore.
        const demoted = await tx.teamMember.updateMany({
          where: { id: membership.id, role: 'OWNER' },
          data: { role: 'MANAGER' },
        });
        if (demoted.count !== 1) throw conflict('La propriété a changé entre-temps');
        await tx.teamMember.update({ where: { id: target.id }, data: { role: 'OWNER' } });
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'team.ownership.transfer',
          targetType: 'team',
          targetId: membership.teamId,
          metadata: { to: target.id, previousRole: target.role },
          requestId: request.id,
        });
        return tx.team.findUniqueOrThrow({
          where: { id: membership.teamId },
          include: { _count: { select: { members: true } } },
        });
      });
      app.collab.revalidate();
      return toTeam(updated, 'MANAGER');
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
      app.collab.revalidate();
      return reply.status(204).send();
    },
  );
}
