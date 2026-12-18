import { Prisma } from '@pika-tactics/database';
import {
  MAX_STRATEGY_VERSIONS,
  createStrategyVersionSchema,
  idSchema,
  restoreStrategyVersionSchema,
} from '@pika-tactics/validation';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { syncStrategyLineups } from '../lineups/lineups.service';
import { writeAudit } from '../../lib/audit';
import { strategyDocumentPrefix } from '../../lib/collab-notifier';
import { ApiError, conflict, forbidden, notFound } from '../../lib/errors';
import {
  loadStrategyAccess,
  person,
  personSchema,
  readDocument,
  strategyDetailSchema,
  toDetail,
} from './strategies.service';

/**
 * Versions nommées d'une stratégie (v0.3) : copies du document enregistré.
 * Consultation : rôles qui peuvent modifier les stratégies (ou propriétaire) ;
 * création, restauration, suppression : droit de modification de la
 * stratégie. Une restauration crée d'abord une version automatique de l'état
 * courant, puis remplace le document (contrôle de révision, 409).
 */

const params = z.object({ id: idSchema });
const versionParams = z.object({ id: idSchema, versionId: idSchema });

const versionSummarySchema = z.object({
  id: z.string(),
  number: z.number().int(),
  name: z.string(),
  title: z.string(),
  automatic: z.boolean(),
  createdBy: personSchema,
  createdAt: z.iso.datetime(),
});
const versionDetailSchema = versionSummarySchema.extend({ document: z.unknown() });

const versionSelect = {
  id: true,
  number: true,
  name: true,
  title: true,
  automatic: true,
  createdAt: true,
  createdBy: { select: { id: true, displayName: true, personaName: true, steamId64: true } },
} satisfies Prisma.StrategyVersionSelect;

type VersionRow = Prisma.StrategyVersionGetPayload<{ select: typeof versionSelect }>;

function toVersion(row: VersionRow) {
  return {
    id: row.id,
    number: row.number,
    name: row.name,
    title: row.title,
    automatic: row.automatic,
    createdBy: person(row.createdBy),
    createdAt: row.createdAt.toISOString(),
  };
}

async function nextNumber(tx: Prisma.TransactionClient, strategyId: string) {
  const [count, last] = await Promise.all([
    tx.strategyVersion.count({ where: { strategyId } }),
    tx.strategyVersion.aggregate({ where: { strategyId }, _max: { number: true } }),
  ]);
  if (count >= MAX_STRATEGY_VERSIONS) {
    throw conflict(
      `Limite de ${MAX_STRATEGY_VERSIONS} versions atteinte : supprimez d’anciennes versions`,
    );
  }
  return (last._max.number ?? 0) + 1;
}

function uniqueConflict(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    throw conflict('Version créée en même temps par quelqu’un d’autre : réessayez');
  }
  throw error;
}

export async function strategyVersionsRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  async function access(request: FastifyRequest, id: string, mode: 'view' | 'edit') {
    const result = await loadStrategyAccess(app, request, id);
    if (!result.permissions.versions || (mode === 'edit' && !result.permissions.edit)) {
      throw forbidden();
    }
    return result;
  }

  app.get(
    '/:id/versions',
    {
      schema: {
        tags: ['strategies'],
        summary: 'Versions nommées (sans document), de la plus récente à la plus ancienne',
        params,
        response: { 200: z.object({ versions: z.array(versionSummarySchema) }) },
      },
    },
    async (request) => {
      const { strategy } = await access(request, request.params.id, 'view');
      const rows = await app.db.strategyVersion.findMany({
        where: { strategyId: strategy.id },
        orderBy: { number: 'desc' },
        select: versionSelect,
      });
      return { versions: rows.map(toVersion) };
    },
  );

  app.post(
    '/:id/versions',
    {
      config: { rateLimit: { max: 120, timeWindow: '1 hour' } },
      schema: {
        tags: ['strategies'],
        summary: 'Créer une version à partir du document enregistré',
        params,
        body: createStrategyVersionSchema,
        response: { 201: versionSummarySchema },
      },
    },
    async (request, reply) => {
      const { strategy, auth } = await access(request, request.params.id, 'edit');
      const document = readDocument(strategy.document);
      if (!document) throw new ApiError('INTERNAL_ERROR', 'Document de stratégie illisible');
      const created = await app.db
        .$transaction(async (tx) => {
          const number = await nextNumber(tx, strategy.id);
          const row = await tx.strategyVersion.create({
            data: {
              strategyId: strategy.id,
              number,
              name: request.body.name,
              title: strategy.title,
              document,
              createdById: auth.user.id,
            },
            select: versionSelect,
          });
          await writeAudit(tx, {
            actorId: auth.user.id,
            action: 'strategy.version.create',
            targetType: 'strategy',
            targetId: strategy.id,
            metadata: { number },
            requestId: request.id,
          });
          return row;
        })
        .catch(uniqueConflict);
      return reply.status(201).send(toVersion(created));
    },
  );

  app.get(
    '/:id/versions/:versionId',
    {
      schema: {
        tags: ['strategies'],
        summary: 'Version complète (document converti au format courant)',
        params: versionParams,
        response: { 200: versionDetailSchema },
      },
    },
    async (request) => {
      const { strategy } = await access(request, request.params.id, 'view');
      const row = await app.db.strategyVersion.findFirst({
        where: { id: request.params.versionId, strategyId: strategy.id },
        select: { ...versionSelect, document: true },
      });
      if (!row) throw notFound('Version introuvable');
      const document = readDocument(row.document);
      if (!document) throw new ApiError('INTERNAL_ERROR', 'Version illisible');
      return { ...toVersion(row), document };
    },
  );

  app.post(
    '/:id/versions/:versionId/restore',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 hour' } },
      schema: {
        tags: ['strategies'],
        summary:
          'Restaurer une version (version automatique de l’état courant, puis remplacement ; 409 si modifiée entre-temps)',
        params: versionParams,
        body: restoreStrategyVersionSchema,
        response: { 200: strategyDetailSchema },
      },
    },
    async (request) => {
      const { strategy, auth } = await access(request, request.params.id, 'edit');
      const version = await app.db.strategyVersion.findFirst({
        where: { id: request.params.versionId, strategyId: strategy.id },
        select: { number: true, document: true },
      });
      if (!version) throw notFound('Version introuvable');
      const restored = readDocument(version.document);
      const current = readDocument(strategy.document);
      if (!restored || !current) {
        throw new ApiError('INTERNAL_ERROR', 'Document de stratégie illisible');
      }
      await app.db
        .$transaction(async (tx) => {
          const number = await nextNumber(tx, strategy.id);
          await tx.strategyVersion.create({
            data: {
              strategyId: strategy.id,
              number,
              name: `#${version.number}`,
              title: strategy.title,
              document: current,
              automatic: true,
              createdById: auth.user.id,
            },
          });
          const result = await tx.strategy.updateMany({
            where: { id: strategy.id, revision: request.body.revision },
            data: {
              document: restored,
              updatedById: auth.user.id,
              revision: { increment: 1 },
              // Remplacement complet : nouvelle époque collaborative (ADR 0016).
              collabEpoch: { increment: 1 },
            },
          });
          if (result.count === 0) {
            throw conflict('La stratégie a été modifiée entre-temps', {
              currentRevision: strategy.revision,
            });
          }
          await tx.strategyCollabState.deleteMany({ where: { strategyId: strategy.id } });
          await syncStrategyLineups(tx, strategy, restored);
          await writeAudit(tx, {
            actorId: auth.user.id,
            action: 'strategy.version.restore',
            targetType: 'strategy',
            targetId: strategy.id,
            metadata: { number: version.number, backup: number },
            requestId: request.id,
          });
        })
        .catch(uniqueConflict);
      app.collab.revalidate(strategyDocumentPrefix(strategy.id));
      return toDetail(await loadStrategyAccess(app, request, strategy.id));
    },
  );

  app.delete(
    '/:id/versions/:versionId',
    {
      schema: {
        tags: ['strategies'],
        summary: 'Supprimer une version',
        params: versionParams,
      },
    },
    async (request, reply) => {
      const { strategy, auth } = await access(request, request.params.id, 'edit');
      await app.db.$transaction(async (tx) => {
        const result = await tx.strategyVersion.deleteMany({
          where: { id: request.params.versionId, strategyId: strategy.id },
        });
        if (result.count === 0) throw notFound('Version introuvable');
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'strategy.version.delete',
          targetType: 'strategy',
          targetId: strategy.id,
          metadata: { versionId: request.params.versionId },
          requestId: request.id,
        });
      });
      return reply.status(204).send();
    },
  );
}
