import {
  DocumentedValueError,
  applyDocumented,
  diffRules,
  unconfirmedKeys,
} from '@pika-tactics/economy-engine';
import { activateRuleSetSchema, confirmDocumentedSchema, idSchema } from '@pika-tactics/validation';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { writeAudit } from '../../lib/audit';
import { ApiError, conflict, notFound } from '../../lib/errors';
import { requirePlatformPermission } from '../../middleware/guards';
import {
  activeRuleSet,
  adminRuleSetDetailSchema,
  readRules,
  requireRules,
  ruleSetInclude,
  ruleSetSummarySchema,
  toRuleSetDetail,
  toRuleSetSummary,
} from './economy.service';

/**
 * Administration des référentiels économiques (ADR 0018). L'extraction est
 * demandée par les routes `admin/map-extractions` (kind ECONOMY) ; ici :
 * consultation, confirmation des paramètres absents des fichiers du jeu,
 * copie en brouillon, activation et suppression d'un brouillon.
 */
const idParams = z.object({ id: idSchema });
const RULESET_HISTORY = 50;

export async function adminEconomyRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  async function load(id: string) {
    const row = await app.db.economyRuleSet.findUnique({ where: { id }, include: ruleSetInclude });
    if (!row) throw notFound('Référentiel introuvable');
    return row;
  }

  async function adminDetail(id: string) {
    const row = await load(id);
    const [active, scenarioCount] = await Promise.all([
      row.status === 'ACTIVE' ? null : activeRuleSet(app.db),
      app.db.economyScenario.count({ where: { ruleSetId: row.id } }),
    ]);
    const activeRules = active ? readRules(active.data) : null;
    return {
      ...toRuleSetDetail(row),
      diffFromActive: activeRules ? diffRules(activeRules, requireRules(row)) : null,
      scenarioCount,
    };
  }

  function assertDraft(row: { status: string }) {
    if (row.status !== 'DRAFT') throw conflict('Seul un brouillon peut être modifié');
  }

  app.get(
    '/rule-sets',
    {
      schema: {
        tags: ['admin'],
        summary: 'Versions du référentiel économique (brouillons compris)',
        response: { 200: z.object({ ruleSets: z.array(ruleSetSummarySchema) }) },
      },
    },
    async (request) => {
      requirePlatformPermission(request, 'admin.referential.manage');
      const rows = await app.db.economyRuleSet.findMany({
        orderBy: { version: 'desc' },
        take: RULESET_HISTORY,
        include: ruleSetInclude,
      });
      return { ruleSets: rows.map(toRuleSetSummary) };
    },
  );

  app.get(
    '/rule-sets/:id',
    {
      schema: {
        tags: ['admin'],
        summary: 'Détail d’une version, écarts avec le référentiel actif',
        params: idParams,
        response: { 200: adminRuleSetDetailSchema },
      },
    },
    async (request) => {
      requirePlatformPermission(request, 'admin.referential.manage');
      return adminDetail(request.params.id);
    },
  );

  app.patch(
    '/rule-sets/:id/documented',
    {
      schema: {
        tags: ['admin'],
        summary: 'Confirmer (et corriger) un paramètre absent des fichiers du jeu, avec sa source',
        params: idParams,
        body: confirmDocumentedSchema,
        response: { 200: adminRuleSetDetailSchema },
      },
    },
    async (request) => {
      const auth = requirePlatformPermission(request, 'admin.referential.manage');
      const row = await load(request.params.id);
      assertDraft(row);
      const { key, value, source } = request.body;
      let next;
      try {
        next = applyDocumented(requireRules(row), key, value, source);
      } catch (error) {
        if (error instanceof DocumentedValueError) {
          throw new ApiError('VALIDATION_FAILED', 'Valeur invalide pour ce paramètre', { key });
        }
        throw error;
      }
      await app.db.$transaction(async (tx) => {
        const updated = await tx.economyRuleSet.updateMany({
          where: { id: row.id, status: 'DRAFT' },
          data: { data: next },
        });
        if (updated.count === 0) throw conflict('Seul un brouillon peut être modifié');
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'admin.economy.documented',
          targetType: 'economy_rule_set',
          targetId: row.id,
          metadata: { version: row.version, key, value },
          requestId: request.id,
        });
      });
      return adminDetail(row.id);
    },
  );

  app.post(
    '/rule-sets/:id/copy',
    {
      config: { rateLimit: { max: 30, timeWindow: '1 hour' } },
      schema: {
        tags: ['admin'],
        summary: 'Nouvelle version en brouillon à partir d’une version existante',
        params: idParams,
        response: { 201: adminRuleSetDetailSchema },
      },
    },
    async (request, reply) => {
      const auth = requirePlatformPermission(request, 'admin.referential.manage');
      const row = await load(request.params.id);
      const created = await app.db.$transaction(async (tx) => {
        const latest = await tx.economyRuleSet.findFirst({ orderBy: { version: 'desc' } });
        const version = (latest?.version ?? 0) + 1;
        const copy = await tx.economyRuleSet.create({
          data: {
            version,
            gameBuild: row.gameBuild,
            manifestId: row.manifestId,
            extractedAt: row.extractedAt,
            data: requireRules(row),
            dataHash: row.dataHash,
            sources: row.sources ?? { files: [], skipped: [] },
            changes: { added: [], removed: [], items: [], rules: [] },
          },
        });
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'admin.economy.copy',
          targetType: 'economy_rule_set',
          targetId: copy.id,
          metadata: { from: row.version, version },
          requestId: request.id,
        });
        return copy;
      });
      return reply.status(201).send(await adminDetail(created.id));
    },
  );

  app.post(
    '/rule-sets/:id/activate',
    {
      schema: {
        tags: ['admin'],
        summary:
          'Activer une version (numéro ressaisi) ; refusé tant qu’un paramètre n’est pas confirmé',
        params: idParams,
        body: activateRuleSetSchema,
        response: { 200: adminRuleSetDetailSchema },
      },
    },
    async (request) => {
      const auth = requirePlatformPermission(request, 'admin.referential.manage');
      const row = await load(request.params.id);
      if (request.body.confirmVersion !== row.version) {
        throw new ApiError('VALIDATION_FAILED', 'Numéro de version incorrect');
      }
      if (row.status === 'ACTIVE') throw conflict('Version déjà active');
      const missing = unconfirmedKeys(requireRules(row));
      if (missing.length > 0) {
        throw conflict('Paramètres non confirmés', { reason: 'UNCONFIRMED', keys: missing });
      }
      await app.db.$transaction(async (tx) => {
        const previous = await tx.economyRuleSet.findFirst({ where: { status: 'ACTIVE' } });
        await tx.economyRuleSet.updateMany({
          where: { status: 'ACTIVE' },
          data: { status: 'ARCHIVED' },
        });
        const updated = await tx.economyRuleSet.updateMany({
          where: { id: row.id, status: row.status },
          data: { status: 'ACTIVE', activatedAt: new Date(), activatedById: auth.user.id },
        });
        if (updated.count === 0) throw conflict('Version modifiée entre-temps');
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'admin.economy.activate',
          targetType: 'economy_rule_set',
          targetId: row.id,
          metadata: { version: row.version, previous: previous?.version ?? null },
          requestId: request.id,
        });
      });
      return adminDetail(row.id);
    },
  );

  app.delete(
    '/rule-sets/:id',
    {
      schema: {
        tags: ['admin'],
        summary: 'Supprimer un brouillon',
        params: idParams,
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      const auth = requirePlatformPermission(request, 'admin.referential.manage');
      const row = await load(request.params.id);
      assertDraft(row);
      await app.db.$transaction(async (tx) => {
        const deleted = await tx.economyRuleSet.deleteMany({
          where: { id: row.id, status: 'DRAFT', scenarios: { none: {} } },
        });
        if (deleted.count === 0) throw conflict('Seul un brouillon peut être supprimé');
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'admin.economy.delete',
          targetType: 'economy_rule_set',
          targetId: row.id,
          metadata: { version: row.version },
          requestId: request.id,
        });
      });
      return reply.status(204).send(null);
    },
  );
}
