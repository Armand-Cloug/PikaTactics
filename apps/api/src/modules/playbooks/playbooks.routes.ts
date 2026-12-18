import type { Prisma } from '@pika-tactics/database';
import { teamRoleHas, type TeamRole } from '@pika-tactics/types';
import {
  createPlaybookSchema,
  idSchema,
  PLAYBOOK_LIMITS,
  slugSchema,
  updatePlaybookSchema,
} from '@pika-tactics/validation';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { writeAudit } from '../../lib/audit';
import { ApiError, conflict, forbidden, notFound } from '../../lib/errors';
import { requireAuth, requireTeamPermission } from '../../middleware/guards';
import {
  person,
  personSchema,
  strategySummarySchema,
  strategySummarySelect,
  toSummary,
} from '../strategies/strategies.service';
import {
  lineupSummarySchema,
  lineupSummarySelect,
  toLineupSummary,
} from '../lineups/lineups.service';
import { mapVersions } from '../maps/maps.service';

/**
 * Playbooks (v0.4) : sélections ordonnées de stratégies d'un même espace.
 * Personnel : son propriétaire seul. Équipe : lecture par les membres (les
 * brouillons restent masqués à qui ne peut pas les modifier), gestion par
 * `team.strategies.edit`. Un non-membre reçoit 404.
 */

const playbookSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  space: z.object({
    kind: z.enum(['personal', 'team']),
    team: z.object({ slug: z.string(), name: z.string() }).nullable(),
  }),
  itemCount: z.number().int(),
  /** Lineups de l'Utility Lab (v0.5). */
  lineupCount: z.number().int(),
  createdBy: personSchema,
  updatedAt: z.iso.datetime(),
  permissions: z.object({ edit: z.boolean() }),
});

const playbookDetailSchema = playbookSchema.extend({
  items: z.array(
    z.object({
      position: z.number().int(),
      note: z.string().nullable(),
      strategy: strategySummarySchema,
    }),
  ),
  lineups: z.array(
    z.object({
      position: z.number().int(),
      note: z.string().nullable(),
      lineup: lineupSummarySchema,
    }),
  ),
  /** Éléments masqués (brouillons non visibles pour ce rôle). */
  hiddenCount: z.number().int(),
});

const personSelect = { id: true, displayName: true, personaName: true, steamId64: true } as const;

const playbookInclude = {
  team: { select: { slug: true, name: true } },
  createdBy: { select: personSelect },
  _count: { select: { items: true, lineups: true } },
} satisfies Prisma.PlaybookInclude;

type PlaybookRow = Prisma.PlaybookGetPayload<{ include: typeof playbookInclude }>;

function toPlaybook(
  row: PlaybookRow,
  edit: boolean,
  itemCount = row._count.items,
  lineupCount = row._count.lineups,
) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    space: {
      kind: row.teamId ? ('team' as const) : ('personal' as const),
      team: row.team ? { slug: row.team.slug, name: row.team.name } : null,
    },
    itemCount,
    lineupCount,
    createdBy: person(row.createdBy),
    updatedAt: row.updatedAt.toISOString(),
    permissions: { edit },
  };
}

interface PlaybookAccess {
  userId: string;
  playbook: PlaybookRow;
  role: TeamRole | null;
  canEdit: boolean;
  /** Voir les brouillons de l'espace. */
  seesDrafts: boolean;
}

export async function playbooksRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  async function access(request: FastifyRequest, id: string): Promise<PlaybookAccess> {
    const auth = requireAuth(request);
    const playbook = await app.db.playbook.findUnique({ where: { id }, include: playbookInclude });
    if (!playbook) throw notFound('Playbook introuvable');
    if (playbook.ownerId) {
      if (playbook.ownerId !== auth.user.id) throw notFound('Playbook introuvable');
      return { userId: auth.user.id, playbook, role: null, canEdit: true, seesDrafts: true };
    }
    const membership = playbook.teamId
      ? await app.db.teamMember.findUnique({
          where: { teamId_userId: { teamId: playbook.teamId, userId: auth.user.id } },
        })
      : null;
    if (!membership || !teamRoleHas(membership.role, 'team.strategies.view')) {
      throw notFound('Playbook introuvable');
    }
    const canEdit = teamRoleHas(membership.role, 'team.strategies.edit');
    return {
      userId: auth.user.id,
      playbook,
      role: membership.role,
      canEdit,
      seesDrafts: canEdit,
    };
  }

  function visibleWhere(seesDrafts: boolean): Prisma.StrategyWhereInput {
    return seesDrafts ? {} : { status: 'PUBLISHED' };
  }

  async function create(
    request: FastifyRequest,
    scope: { teamId: string } | { ownerId: string },
    body: z.infer<typeof createPlaybookSchema>,
    actorId: string,
  ) {
    return app.db.$transaction(async (tx) => {
      const count = await tx.playbook.count({ where: scope });
      if (count >= PLAYBOOK_LIMITS.perSpace) {
        throw conflict(`Limite de ${PLAYBOOK_LIMITS.perSpace} playbooks atteinte`);
      }
      const row = await tx.playbook.create({
        data: {
          ...scope,
          name: body.name,
          description: body.description || null,
          createdById: actorId,
        },
        include: playbookInclude,
      });
      await writeAudit(tx, {
        actorId,
        action: 'playbook.create',
        targetType: 'playbook',
        targetId: row.id,
        requestId: request.id,
      });
      return row;
    });
  }

  const list = { 200: z.object({ playbooks: z.array(playbookSchema) }) };

  app.get(
    '/users/me/playbooks',
    { schema: { tags: ['playbooks'], summary: 'Playbooks personnels', response: list } },
    async (request) => {
      const auth = requireAuth(request);
      const rows = await app.db.playbook.findMany({
        where: { ownerId: auth.user.id },
        include: playbookInclude,
        orderBy: { updatedAt: 'desc' },
      });
      return { playbooks: rows.map((row) => toPlaybook(row, true)) };
    },
  );

  app.post(
    '/users/me/playbooks',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 hour' } },
      schema: {
        tags: ['playbooks'],
        summary: 'Créer un playbook personnel',
        body: createPlaybookSchema,
        response: { 201: playbookSchema },
      },
    },
    async (request, reply) => {
      const auth = requireAuth(request);
      const row = await create(request, { ownerId: auth.user.id }, request.body, auth.user.id);
      return reply.status(201).send(toPlaybook(row, true));
    },
  );

  app.get(
    '/teams/:slug/playbooks',
    {
      schema: {
        tags: ['playbooks'],
        summary: 'Playbooks partagés de l’équipe',
        params: z.object({ slug: slugSchema }),
        response: list,
      },
    },
    async (request) => {
      const { membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.strategies.view',
      );
      const canEdit = teamRoleHas(membership.role, 'team.strategies.edit');
      const rows = await app.db.playbook.findMany({
        where: { teamId: membership.teamId },
        include: playbookInclude,
        orderBy: { updatedAt: 'desc' },
      });
      // Nombre d'éléments visibles pour ce rôle (brouillons exclus si besoin).
      const counts = canEdit
        ? null
        : await app.db.playbookItem.groupBy({
            by: ['playbookId'],
            where: {
              playbookId: { in: rows.map((row) => row.id) },
              strategy: { status: 'PUBLISHED' },
            },
            _count: { _all: true },
          });
      return {
        playbooks: rows.map((row) =>
          toPlaybook(
            row,
            canEdit,
            counts
              ? (counts.find((entry) => entry.playbookId === row.id)?._count._all ?? 0)
              : undefined,
          ),
        ),
      };
    },
  );

  app.post(
    '/teams/:slug/playbooks',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 hour' } },
      schema: {
        tags: ['playbooks'],
        summary: 'Créer un playbook d’équipe',
        params: z.object({ slug: slugSchema }),
        body: createPlaybookSchema,
        response: { 201: playbookSchema },
      },
    },
    async (request, reply) => {
      const { auth, membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.strategies.edit',
      );
      const row = await create(request, { teamId: membership.teamId }, request.body, auth.user.id);
      return reply.status(201).send(toPlaybook(row, true));
    },
  );

  async function detail(result: PlaybookAccess) {
    const items = await app.db.playbookItem.findMany({
      where: { playbookId: result.playbook.id },
      include: { strategy: { select: strategySummarySelect } },
      orderBy: { position: 'asc' },
    });
    const visible = items.filter(
      (item) => result.seesDrafts || item.strategy.status === 'PUBLISHED',
    );
    const lineupItems = await app.db.playbookLineup.findMany({
      where: { playbookId: result.playbook.id },
      include: { lineup: { select: lineupSummarySelect(result.userId) } },
      orderBy: { position: 'asc' },
    });
    const visibleLineups = lineupItems.filter(
      (item) => result.seesDrafts || item.lineup.status === 'PUBLISHED',
    );
    const versions = await mapVersions(
      app.db,
      visibleLineups.map((item) => item.lineup.mapSlug),
    );
    return {
      ...toPlaybook(result.playbook, result.canEdit, visible.length, visibleLineups.length),
      items: visible.map((item) => ({
        position: item.position,
        note: item.note,
        strategy: toSummary(item.strategy),
      })),
      lineups: visibleLineups.map((item) => ({
        position: item.position,
        note: item.note,
        lineup: toLineupSummary(
          item.lineup,
          versions.get(item.lineup.mapSlug) ?? item.lineup.mapVersion,
        ),
      })),
      hiddenCount: items.length - visible.length + (lineupItems.length - visibleLineups.length),
    };
  }

  const idParams = z.object({ id: idSchema });

  app.get(
    '/playbooks/:id',
    {
      schema: {
        tags: ['playbooks'],
        summary: 'Playbook et ses stratégies (dans l’ordre)',
        params: idParams,
        response: { 200: playbookDetailSchema },
      },
    },
    async (request) => detail(await access(request, request.params.id)),
  );

  app.patch(
    '/playbooks/:id',
    {
      schema: {
        tags: ['playbooks'],
        summary: 'Modifier un playbook (la liste ordonnée remplace la précédente)',
        params: idParams,
        body: updatePlaybookSchema,
        response: { 200: playbookDetailSchema },
      },
    },
    async (request) => {
      const result = await access(request, request.params.id);
      if (!result.canEdit) throw forbidden();
      const { playbook } = result;
      const { name, description, items, lineups } = request.body;
      const space = playbook.teamId ? { teamId: playbook.teamId } : { ownerId: playbook.ownerId };
      await app.db.$transaction(async (tx) => {
        if (items) {
          // Isolation : uniquement des stratégies du même espace.
          const found = await tx.strategy.count({
            where: {
              id: { in: items.map((item) => item.strategyId) },
              ...(playbook.teamId ? { teamId: playbook.teamId } : { ownerId: playbook.ownerId }),
              ...visibleWhere(result.seesDrafts),
            },
          });
          if (found !== items.length) {
            throw new ApiError('VALIDATION_FAILED', 'Stratégie introuvable dans cet espace');
          }
          await tx.playbookItem.deleteMany({ where: { playbookId: playbook.id } });
          await tx.playbookItem.createMany({
            data: items.map((item, position) => ({
              playbookId: playbook.id,
              strategyId: item.strategyId,
              position,
              note: item.note || null,
            })),
          });
        }
        if (lineups) {
          // Isolation : uniquement des lineups du même espace.
          const found = await tx.lineup.count({
            where: {
              id: { in: lineups.map((item) => item.lineupId) },
              ...space,
              ...(result.seesDrafts ? {} : { status: 'PUBLISHED' as const }),
            },
          });
          if (found !== lineups.length) {
            throw new ApiError('VALIDATION_FAILED', 'Lineup introuvable dans cet espace');
          }
          await tx.playbookLineup.deleteMany({ where: { playbookId: playbook.id } });
          await tx.playbookLineup.createMany({
            data: lineups.map((item, position) => ({
              playbookId: playbook.id,
              lineupId: item.lineupId,
              position,
              note: item.note || null,
            })),
          });
        }
        await tx.playbook.update({
          where: { id: playbook.id },
          data: {
            ...(name !== undefined ? { name } : {}),
            ...(description !== undefined ? { description: description || null } : {}),
            // Date de modification mise à jour même si seuls les éléments changent.
            updatedAt: new Date(),
          },
        });
        await writeAudit(tx, {
          actorId: result.userId,
          action: 'playbook.update',
          targetType: 'playbook',
          targetId: playbook.id,
          metadata: {
            fields: Object.keys(request.body),
            items: items?.length ?? null,
            lineups: lineups?.length ?? null,
          },
          requestId: request.id,
        });
      });
      return detail(await access(request, request.params.id));
    },
  );

  app.delete(
    '/playbooks/:id',
    { schema: { tags: ['playbooks'], summary: 'Supprimer un playbook', params: idParams } },
    async (request, reply) => {
      const result = await access(request, request.params.id);
      if (!result.canEdit) throw forbidden();
      await app.db.$transaction(async (tx) => {
        await tx.playbook.delete({ where: { id: result.playbook.id } });
        await writeAudit(tx, {
          actorId: result.userId,
          action: 'playbook.delete',
          targetType: 'playbook',
          targetId: result.playbook.id,
          requestId: request.id,
        });
      });
      return reply.status(204).send();
    },
  );
}
