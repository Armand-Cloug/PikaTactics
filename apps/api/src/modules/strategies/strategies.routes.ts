import type { Prisma } from '@pika-tactics/database';
import { teamRoleHas } from '@pika-tactics/types';
import {
  createStrategySchema,
  duplicateStrategySchema,
  idSchema,
  slugSchema,
  strategyListQuerySchema,
  updateStrategySchema,
  type CreateStrategyInput,
} from '@pika-tactics/validation';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { syncStrategyLineups } from '../lineups/lineups.service';
import { writeAudit } from '../../lib/audit';
import { strategyDocumentPrefix } from '../../lib/collab-notifier';
import { ApiError, conflict, forbidden } from '../../lib/errors';
import { requireAuth, requireTeamPermission } from '../../middleware/guards';
import { findUsableMap } from '../maps/maps.service';
import {
  MAX_PERSONAL_STRATEGIES,
  MAX_TEAM_STRATEGIES,
  defaultDocumentFor,
  loadStrategyAccess,
  readDocument,
  statusAudit,
  strategyDetailSchema,
  strategySummarySchema,
  strategySummarySelect,
  toDetail,
  toSummary,
} from './strategies.service';

/** Corps des stratégies : document jusqu'à 512 Kio, marge JSON comprise. */
const STRATEGY_BODY_LIMIT = 640 * 1024;

const listResponse = z.object({ strategies: z.array(strategySummarySchema) });
const idParams = z.object({ id: idSchema });

function listWhere(query: z.infer<typeof strategyListQuerySchema>): Prisma.StrategyWhereInput {
  return {
    ...(query.mapSlug ? { mapSlug: query.mapSlug } : {}),
    ...(query.side ? { side: query.side } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.q ? { title: { contains: query.q } } : {}),
  };
}

async function createStrategy(
  app: FastifyInstance,
  request: FastifyRequest,
  body: CreateStrategyInput,
  scope: { teamId: string } | { ownerId: string },
) {
  const auth = requireAuth(request);
  if (!(await findUsableMap(app.db, body.mapSlug))) {
    throw new ApiError('VALIDATION_FAILED', 'Carte inconnue ou indisponible');
  }
  const document = body.document ?? (await defaultDocumentFor(app.db, auth.user.id));
  return app.db.$transaction(async (tx) => {
    const count = await tx.strategy.count({ where: scope });
    const max = 'teamId' in scope ? MAX_TEAM_STRATEGIES : MAX_PERSONAL_STRATEGIES;
    if (count >= max) throw conflict(`Limite de ${max} stratégies atteinte`);
    const created = await tx.strategy.create({
      data: {
        ...scope,
        authorId: auth.user.id,
        updatedById: auth.user.id,
        title: body.title,
        description: body.description || null,
        mapSlug: body.mapSlug,
        side: body.side,
        tags: body.tags ?? [],
        document,
      },
      select: strategySummarySelect,
    });
    await syncStrategyLineups(tx, created, document);
    await writeAudit(tx, {
      actorId: auth.user.id,
      action: 'strategy.create',
      targetType: 'strategy',
      targetId: created.id,
      metadata: { scope: 'teamId' in scope ? 'team' : 'personal', mapSlug: body.mapSlug },
      requestId: request.id,
    });
    return toSummary(created);
  });
}

/** Liste et création des stratégies d'une équipe : /api/v1/teams/:slug/strategies */
export async function teamStrategiesRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const params = z.object({ slug: slugSchema });

  app.get(
    '/',
    {
      schema: {
        tags: ['strategies'],
        summary: 'Stratégies de l’équipe (brouillons réservés aux éditeurs)',
        params,
        querystring: strategyListQuerySchema,
        response: { 200: listResponse },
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
      const where = listWhere(request.query);
      const rows = await app.db.strategy.findMany({
        where: {
          ...where,
          teamId: membership.teamId,
          ...(canEdit ? {} : { status: 'PUBLISHED' }),
        },
        select: strategySummarySelect,
        orderBy: { updatedAt: 'desc' },
        take: MAX_TEAM_STRATEGIES,
      });
      return { strategies: rows.map(toSummary) };
    },
  );

  app.post(
    '/',
    {
      bodyLimit: STRATEGY_BODY_LIMIT,
      config: { rateLimit: { max: 60, timeWindow: '1 hour' } },
      schema: {
        tags: ['strategies'],
        summary: 'Créer une stratégie d’équipe (brouillon)',
        params,
        body: createStrategySchema,
        response: { 201: strategySummarySchema },
      },
    },
    async (request, reply) => {
      const { membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.strategies.edit',
      );
      const summary = await createStrategy(app, request, request.body, {
        teamId: membership.teamId,
      });
      return reply.status(201).send(summary);
    },
  );
}

/** Stratégies personnelles : /api/v1/users/me/strategies */
export async function personalStrategiesRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/',
    {
      schema: {
        tags: ['strategies'],
        summary: 'Stratégies personnelles de l’utilisateur connecté',
        querystring: strategyListQuerySchema,
        response: { 200: listResponse },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const rows = await app.db.strategy.findMany({
        where: { ...listWhere(request.query), ownerId: auth.user.id },
        select: strategySummarySelect,
        orderBy: { updatedAt: 'desc' },
        take: MAX_PERSONAL_STRATEGIES,
      });
      return { strategies: rows.map(toSummary) };
    },
  );

  app.post(
    '/',
    {
      bodyLimit: STRATEGY_BODY_LIMIT,
      config: { rateLimit: { max: 60, timeWindow: '1 hour' } },
      schema: {
        tags: ['strategies'],
        summary: 'Créer une stratégie personnelle',
        body: createStrategySchema,
        response: { 201: strategySummarySchema },
      },
    },
    async (request, reply) => {
      const auth = requireAuth(request);
      const summary = await createStrategy(app, request, request.body, { ownerId: auth.user.id });
      return reply.status(201).send(summary);
    },
  );
}

/** Lecture, enregistrement, duplication, suppression : /api/v1/strategies/:id */
export async function strategiesRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/:id',
    {
      schema: {
        tags: ['strategies'],
        summary: 'Stratégie complète (document et droits de l’utilisateur)',
        params: idParams,
        response: { 200: strategyDetailSchema },
      },
    },
    async (request) => toDetail(await loadStrategyAccess(app, request, request.params.id)),
  );

  app.patch(
    '/:id',
    {
      bodyLimit: STRATEGY_BODY_LIMIT,
      config: { rateLimit: { max: 600, timeWindow: '1 hour' } },
      schema: {
        tags: ['strategies'],
        summary: 'Enregistrer (contrôle de révision : 409 si modifiée entre-temps)',
        params: idParams,
        body: updateStrategySchema,
        response: { 200: strategyDetailSchema },
      },
    },
    async (request) => {
      const access = await loadStrategyAccess(app, request, request.params.id);
      const { revision, ...changes } = request.body;
      const { strategy, auth } = access;
      const statusChange = statusAudit(strategy.status, changes.status);
      if (statusChange && !access.permissions.publish) throw forbidden();
      // Dépublier rend la stratégie modifiable par les éditeurs : seul le droit
      // de publication compte alors, même si le contenu change en même temps.
      if (!access.permissions.edit && !(statusChange && access.permissions.publish)) {
        throw forbidden();
      }

      const replacesDocument = changes.document !== undefined;
      await app.db.$transaction(async (tx) => {
        const result = await tx.strategy.updateMany({
          where: { id: strategy.id, ...(revision !== undefined ? { revision } : {}) },
          data: {
            ...(changes.title !== undefined ? { title: changes.title } : {}),
            ...(changes.side !== undefined ? { side: changes.side } : {}),
            ...(changes.description !== undefined
              ? { description: changes.description || null }
              : {}),
            ...(changes.tags !== undefined ? { tags: changes.tags } : {}),
            ...(changes.status !== undefined ? { status: changes.status } : {}),
            ...(changes.document !== undefined ? { document: changes.document } : {}),
            updatedById: auth.user.id,
            revision: { increment: 1 },
            // Remplacement hors session collaborative (ADR 0016) : nouvelle
            // époque, les sessions en cours sont rechargées.
            ...(replacesDocument ? { collabEpoch: { increment: 1 } } : {}),
          },
        });
        if (result.count === 0) {
          throw conflict('La stratégie a été modifiée entre-temps', {
            currentRevision: strategy.revision,
          });
        }
        if (changes.document !== undefined) {
          await tx.strategyCollabState.deleteMany({ where: { strategyId: strategy.id } });
          await syncStrategyLineups(tx, strategy, changes.document);
        }
        if (statusChange) {
          await writeAudit(tx, {
            actorId: auth.user.id,
            action: statusChange,
            targetType: 'strategy',
            targetId: strategy.id,
            requestId: request.id,
          });
        }
      });
      // Statut changé (droits de lecture ou d'édition) ou document remplacé.
      if (replacesDocument || statusChange) {
        app.collab.revalidate(strategyDocumentPrefix(strategy.id));
      }
      return toDetail(await loadStrategyAccess(app, request, strategy.id));
    },
  );

  app.post(
    '/:id/duplicate',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 hour' } },
      schema: {
        tags: ['strategies'],
        summary: 'Dupliquer en brouillon (même espace, ou vers l’espace personnel ou une équipe)',
        params: idParams,
        body: duplicateStrategySchema,
        response: { 201: strategySummarySchema },
      },
    },
    async (request, reply) => {
      const access = await loadStrategyAccess(app, request, request.params.id);
      const { strategy, auth } = access;
      // Copier une stratégie d'équipe (dans l'équipe ou hors d'elle) exige le
      // droit de modifier les stratégies de cette équipe.
      const canCopy = strategy.ownerId
        ? true
        : access.role !== null && teamRoleHas(access.role, 'team.strategies.edit');
      if (!canCopy) throw forbidden();
      const document = readDocument(strategy.document);
      if (!document) throw new ApiError('INTERNAL_ERROR', 'Document de stratégie illisible');
      const target = request.body.target;
      let scope: { ownerId: string } | { teamId: string };
      if (!target) {
        scope = strategy.ownerId
          ? { ownerId: strategy.ownerId }
          : { teamId: strategy.teamId ?? '' };
      } else if (target.kind === 'personal') {
        scope = { ownerId: auth.user.id };
      } else {
        // Équipe de destination : membre avec droit de modification (404 sinon).
        const { membership } = await requireTeamPermission(
          app,
          request,
          target.slug,
          'team.strategies.edit',
        );
        scope = { teamId: membership.teamId };
      }
      const copy = await app.db.$transaction(async (tx) => {
        const count = await tx.strategy.count({ where: scope });
        const max = 'teamId' in scope ? MAX_TEAM_STRATEGIES : MAX_PERSONAL_STRATEGIES;
        if (count >= max) throw conflict(`Limite de ${max} stratégies atteinte`);
        const created = await tx.strategy.create({
          data: {
            ...scope,
            authorId: auth.user.id,
            updatedById: auth.user.id,
            title: request.body.title,
            description: strategy.description,
            mapSlug: strategy.mapSlug,
            side: strategy.side,
            tags: strategy.tags ?? [],
            document,
          },
          select: strategySummarySelect,
        });
        // Espace différent : seules les lineups du nouvel espace restent liées.
        await syncStrategyLineups(tx, created, document);
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'strategy.duplicate',
          targetType: 'strategy',
          targetId: created.id,
          metadata: { sourceId: strategy.id, target: target?.kind ?? 'same' },
          requestId: request.id,
        });
        return created;
      });
      return reply.status(201).send(toSummary(copy));
    },
  );

  app.delete(
    '/:id',
    { schema: { tags: ['strategies'], summary: 'Supprimer une stratégie', params: idParams } },
    async (request, reply) => {
      const access = await loadStrategyAccess(app, request, request.params.id);
      if (!access.permissions.delete) throw forbidden();
      await app.db.$transaction(async (tx) => {
        await tx.strategy.delete({ where: { id: access.strategy.id } });
        await writeAudit(tx, {
          actorId: access.auth.user.id,
          action: 'strategy.delete',
          targetType: 'strategy',
          targetId: access.strategy.id,
          metadata: { title: access.strategy.title, mapSlug: access.strategy.mapSlug },
          requestId: request.id,
        });
      });
      app.collab.revalidate(strategyDocumentPrefix(access.strategy.id));
      return reply.status(204).send();
    },
  );
}
