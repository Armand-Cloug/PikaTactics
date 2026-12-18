import { Prisma } from '@pika-tactics/database';
import {
  createRosterSchema,
  idSchema,
  ROSTER_SLOTS,
  slugSchema,
  TEAM_LIMITS,
  updateRosterSchema,
  type RosterSlot,
} from '@pika-tactics/validation';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { writeAudit } from '../../lib/audit';
import { ApiError, conflict, notFound } from '../../lib/errors';
import { requireTeamPermission } from '../../middleware/guards';
import { memberSchema, memberUserSelect, toMember } from './teams.routes';

/**
 * Rosters (v0.4) : sous-ensembles nommés des membres (titulaires, remplaçants,
 * encadrement). Lecture : membres ; gestion : `team.rosters.manage`.
 */

const rosterSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  members: z.array(
    z.object({ slot: z.enum(ROSTER_SLOTS), position: z.number().int(), member: memberSchema }),
  ),
  updatedAt: z.iso.datetime(),
});

const rosterInclude = {
  members: {
    include: { member: { include: { user: { select: memberUserSelect } } } },
    orderBy: [{ slot: 'asc' }, { position: 'asc' }],
  },
} satisfies Prisma.RosterInclude;

type RosterRow = Prisma.RosterGetPayload<{ include: typeof rosterInclude }>;

function toRoster(row: RosterRow) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    members: row.members.map((entry) => ({
      slot: entry.slot,
      position: entry.position,
      member: toMember(entry.member),
    })),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const slugParams = z.object({ slug: slugSchema });
const rosterParams = z.object({ slug: slugSchema, rosterId: idSchema });

export async function rostersRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  /** Les membres cités doivent appartenir à l'équipe (isolation stricte). */
  async function checkMembers(
    tx: Prisma.TransactionClient,
    teamId: string,
    members: { memberId: string; slot: RosterSlot }[],
  ) {
    if (members.length === 0) return;
    const found = await tx.teamMember.count({
      where: { teamId, id: { in: members.map((member) => member.memberId) } },
    });
    if (found !== members.length) {
      throw new ApiError('VALIDATION_FAILED', 'Membre inconnu dans cette équipe');
    }
  }

  function rows(rosterId: string, members: { memberId: string; slot: RosterSlot }[]) {
    return members.map((member, position) => ({
      rosterId,
      memberId: member.memberId,
      slot: member.slot,
      position,
    }));
  }

  function duplicateName(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw conflict('Un roster porte déjà ce nom');
    }
    throw error;
  }

  app.get(
    '/:slug/rosters',
    {
      schema: {
        tags: ['teams'],
        summary: 'Rosters de l’équipe',
        params: slugParams,
        response: { 200: z.object({ rosters: z.array(rosterSchema) }) },
      },
    },
    async (request) => {
      const { membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.members.view',
      );
      const rosters = await app.db.roster.findMany({
        where: { teamId: membership.teamId },
        include: rosterInclude,
        orderBy: { createdAt: 'asc' },
      });
      return { rosters: rosters.map(toRoster) };
    },
  );

  app.post(
    '/:slug/rosters',
    {
      schema: {
        tags: ['teams'],
        summary: 'Créer un roster',
        params: slugParams,
        body: createRosterSchema,
        response: { 201: rosterSchema },
      },
    },
    async (request, reply) => {
      const { auth, membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.rosters.manage',
      );
      const { name, description, members } = request.body;
      const created = await app.db
        .$transaction(async (tx) => {
          const count = await tx.roster.count({ where: { teamId: membership.teamId } });
          if (count >= TEAM_LIMITS.rosters) {
            throw conflict(`Limite de ${TEAM_LIMITS.rosters} rosters atteinte`);
          }
          await checkMembers(tx, membership.teamId, members);
          const roster = await tx.roster.create({
            data: { teamId: membership.teamId, name, description: description || null },
          });
          await tx.rosterMember.createMany({ data: rows(roster.id, members) });
          await writeAudit(tx, {
            actorId: auth.user.id,
            action: 'team.roster.create',
            targetType: 'team',
            targetId: membership.teamId,
            metadata: { rosterId: roster.id, members: members.length },
            requestId: request.id,
          });
          return tx.roster.findUniqueOrThrow({ where: { id: roster.id }, include: rosterInclude });
        })
        .catch(duplicateName);
      return reply.status(201).send(toRoster(created));
    },
  );

  app.patch(
    '/:slug/rosters/:rosterId',
    {
      schema: {
        tags: ['teams'],
        summary: 'Modifier un roster (la liste des membres remplace la précédente)',
        params: rosterParams,
        body: updateRosterSchema,
        response: { 200: rosterSchema },
      },
    },
    async (request) => {
      const { auth, membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.rosters.manage',
      );
      const { name, description, members } = request.body;
      const updated = await app.db
        .$transaction(async (tx) => {
          const roster = await tx.roster.findFirst({
            where: { id: request.params.rosterId, teamId: membership.teamId },
          });
          if (!roster) throw notFound('Roster introuvable');
          await tx.roster.update({
            where: { id: roster.id },
            data: {
              ...(name !== undefined ? { name } : {}),
              ...(description !== undefined ? { description: description || null } : {}),
            },
          });
          if (members) {
            await checkMembers(tx, membership.teamId, members);
            await tx.rosterMember.deleteMany({ where: { rosterId: roster.id } });
            await tx.rosterMember.createMany({ data: rows(roster.id, members) });
          }
          await writeAudit(tx, {
            actorId: auth.user.id,
            action: 'team.roster.update',
            targetType: 'team',
            targetId: membership.teamId,
            metadata: { rosterId: roster.id, fields: Object.keys(request.body) },
            requestId: request.id,
          });
          return tx.roster.findUniqueOrThrow({ where: { id: roster.id }, include: rosterInclude });
        })
        .catch(duplicateName);
      return toRoster(updated);
    },
  );

  app.delete(
    '/:slug/rosters/:rosterId',
    { schema: { tags: ['teams'], summary: 'Supprimer un roster', params: rosterParams } },
    async (request, reply) => {
      const { auth, membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.rosters.manage',
      );
      await app.db.$transaction(async (tx) => {
        const result = await tx.roster.deleteMany({
          where: { id: request.params.rosterId, teamId: membership.teamId },
        });
        if (result.count === 0) throw notFound('Roster introuvable');
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'team.roster.delete',
          targetType: 'team',
          targetId: membership.teamId,
          metadata: { rosterId: request.params.rosterId },
          requestId: request.id,
        });
      });
      return reply.status(204).send();
    },
  );
}
