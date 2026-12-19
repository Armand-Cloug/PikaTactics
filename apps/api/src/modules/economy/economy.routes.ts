import type { Prisma } from '@pika-tactics/database';
import {
  createScenarioDocument,
  scenarioItems,
  type ScenarioDocument,
} from '@pika-tactics/economy-engine';
import { teamRoleHas } from '@pika-tactics/types';
import {
  ECONOMY_LIMITS,
  createEconomyScenarioSchema,
  economyScenarioListQuerySchema,
  idSchema,
  slugSchema,
  updateEconomyScenarioSchema,
  type CreateEconomyScenarioInput,
} from '@pika-tactics/validation';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { writeAudit } from '../../lib/audit';
import { ApiError, conflict, forbidden, notFound } from '../../lib/errors';
import { requireAuth, requireTeamPermission } from '../../middleware/guards';
import {
  activeRuleSet,
  requireRules,
  resolveScenarioAccess,
  ruleSetDetailSchema,
  ruleSetInclude,
  ruleSetSummarySchema,
  scenarioDetailSchema,
  scenarioSelect,
  scenarioSummarySchema,
  toRuleSetDetail,
  toRuleSetSummary,
  toScenarioDetail,
  toScenarioSummary,
  unknownItems,
} from './economy.service';

type Scope = { teamId: string } | { ownerId: string };

const idParams = z.object({ id: idSchema });
const listResponse = z.object({ scenarios: z.array(scenarioSummarySchema) });

const PROPOSAL_NAMES = { fr: 'Proposition A', en: 'Proposal A' } as const;

/** Référentiel publié (actif ou archivé) : les brouillons restent à l'administration. */
async function publishedRuleSet(app: FastifyInstance, id: string) {
  const row = await app.db.economyRuleSet.findUnique({ where: { id }, include: ruleSetInclude });
  if (!row || row.status === 'DRAFT') throw notFound('Référentiel introuvable');
  return row;
}

/** Stratégie du même espace (sinon : refus, sans révéler son existence). */
async function assertStrategyInScope(app: FastifyInstance, strategyId: string, scope: Scope) {
  const strategy = await app.db.strategy.findFirst({
    where: { id: strategyId, ...scope },
    select: { id: true },
  });
  if (!strategy) throw new ApiError('VALIDATION_FAILED', 'Stratégie inconnue dans cet espace');
}

function assertKnownItems(rules: ReturnType<typeof requireRules>, document: ScenarioDocument) {
  const unknown = unknownItems(rules, scenarioItems(document));
  if (unknown.length > 0) {
    throw new ApiError('VALIDATION_FAILED', 'Objets absents du référentiel', { items: unknown });
  }
}

/** Référentiels publiés et référentiel actif : /api/v1/economy */
export async function economyRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/rules',
    {
      schema: {
        tags: ['economy'],
        summary: 'Référentiel économique actif (null tant qu’aucun n’est activé)',
        response: { 200: z.object({ ruleSet: ruleSetDetailSchema.nullable() }) },
      },
    },
    async (request) => {
      requireAuth(request);
      const row = await activeRuleSet(app.db);
      return { ruleSet: row ? toRuleSetDetail(row) : null };
    },
  );

  app.get(
    '/rule-sets',
    {
      schema: {
        tags: ['economy'],
        summary: 'Versions publiées du référentiel (historique)',
        response: { 200: z.object({ ruleSets: z.array(ruleSetSummarySchema) }) },
      },
    },
    async (request) => {
      requireAuth(request);
      const rows = await app.db.economyRuleSet.findMany({
        where: { status: { not: 'DRAFT' } },
        orderBy: { version: 'desc' },
        take: 50,
        include: ruleSetInclude,
      });
      return { ruleSets: rows.map(toRuleSetSummary) };
    },
  );

  app.get(
    '/rule-sets/:id',
    {
      schema: {
        tags: ['economy'],
        summary: 'Détail d’une version publiée',
        params: idParams,
        response: { 200: ruleSetDetailSchema },
      },
    },
    async (request) => {
      requireAuth(request);
      return toRuleSetDetail(await publishedRuleSet(app, request.params.id));
    },
  );
}

async function listScenarios(
  app: FastifyInstance,
  where: Prisma.EconomyScenarioWhereInput,
  strategyId: string | undefined,
  seesDrafts: boolean,
  take: number,
) {
  const rows = await app.db.economyScenario.findMany({
    where: { ...where, ...(strategyId ? { strategyId } : {}) },
    select: scenarioSelect,
    orderBy: { updatedAt: 'desc' },
    take,
  });
  return rows.map((row) => toScenarioSummary(row, seesDrafts));
}

async function createScenario(
  app: FastifyInstance,
  request: FastifyRequest,
  body: CreateEconomyScenarioInput,
  scope: Scope,
) {
  const auth = requireAuth(request);
  const ruleSet = await activeRuleSet(app.db);
  if (!ruleSet) {
    throw conflict('Aucun référentiel économique actif', { reason: 'NO_ACTIVE_RULESET' });
  }
  if (body.strategyId) await assertStrategyInScope(app, body.strategyId, scope);
  const preference = await app.db.userPreference.findUnique({ where: { userId: auth.user.id } });
  const document = createScenarioDocument(
    requireRules(ruleSet),
    body.side,
    [],
    PROPOSAL_NAMES[preference?.locale ?? 'fr'],
  );
  const created = await app.db.$transaction(async (tx) => {
    const count = await tx.economyScenario.count({ where: scope });
    const max = 'teamId' in scope ? ECONOMY_LIMITS.perTeam : ECONOMY_LIMITS.perPersonal;
    if (count >= max) throw conflict(`Limite de ${max} scénarios atteinte`);
    const row = await tx.economyScenario.create({
      data: {
        ...scope,
        authorId: auth.user.id,
        updatedById: auth.user.id,
        ruleSetId: ruleSet.id,
        strategyId: body.strategyId ?? null,
        title: body.title,
        description: body.description || null,
        document,
      },
      select: { id: true },
    });
    await writeAudit(tx, {
      actorId: auth.user.id,
      action: 'economy.scenario.create',
      targetType: 'economy_scenario',
      targetId: row.id,
      metadata: { scope: 'teamId' in scope ? 'team' : 'personal', ruleSet: ruleSet.version },
      requestId: request.id,
    });
    return row;
  });
  return toScenarioDetail(await resolveScenarioAccess(app, auth, created.id));
}

const createRoute = { config: { rateLimit: { max: 120, timeWindow: '1 hour' } } };

/** Scénarios d'une équipe : /api/v1/teams/:slug/economy-scenarios */
export async function teamScenariosRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const params = z.object({ slug: slugSchema });

  app.get(
    '/',
    {
      schema: {
        tags: ['economy'],
        summary: 'Scénarios économiques de l’équipe',
        params,
        querystring: economyScenarioListQuerySchema,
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
      const scenarios = await listScenarios(
        app,
        { teamId: membership.teamId },
        request.query.strategyId,
        teamRoleHas(membership.role, 'team.strategies.edit'),
        ECONOMY_LIMITS.perTeam,
      );
      return { scenarios };
    },
  );

  app.post(
    '/',
    {
      ...createRoute,
      schema: {
        tags: ['economy'],
        summary: 'Créer un scénario d’équipe (référentiel actif)',
        params,
        body: createEconomyScenarioSchema,
        response: { 201: scenarioDetailSchema },
      },
    },
    async (request, reply) => {
      const { membership } = await requireTeamPermission(
        app,
        request,
        request.params.slug,
        'team.strategies.edit',
      );
      const detail = await createScenario(app, request, request.body, {
        teamId: membership.teamId,
      });
      return reply.status(201).send(detail);
    },
  );
}

/** Scénarios personnels : /api/v1/users/me/economy-scenarios */
export async function personalScenariosRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/',
    {
      schema: {
        tags: ['economy'],
        summary: 'Scénarios économiques personnels',
        querystring: economyScenarioListQuerySchema,
        response: { 200: listResponse },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const scenarios = await listScenarios(
        app,
        { ownerId: auth.user.id },
        request.query.strategyId,
        true,
        ECONOMY_LIMITS.perPersonal,
      );
      return { scenarios };
    },
  );

  app.post(
    '/',
    {
      ...createRoute,
      schema: {
        tags: ['economy'],
        summary: 'Créer un scénario personnel (référentiel actif)',
        body: createEconomyScenarioSchema,
        response: { 201: scenarioDetailSchema },
      },
    },
    async (request, reply) => {
      const auth = requireAuth(request);
      const detail = await createScenario(app, request, request.body, { ownerId: auth.user.id });
      return reply.status(201).send(detail);
    },
  );
}

/** Fiche, enregistrement, suppression : /api/v1/economy-scenarios/:id */
export async function scenariosRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/:id',
    {
      schema: {
        tags: ['economy'],
        summary: 'Scénario économique (document et droits)',
        params: idParams,
        response: { 200: scenarioDetailSchema },
      },
    },
    async (request) =>
      toScenarioDetail(await resolveScenarioAccess(app, requireAuth(request), request.params.id)),
  );

  app.patch(
    '/:id',
    {
      config: { rateLimit: { max: 600, timeWindow: '1 hour' } },
      schema: {
        tags: ['economy'],
        summary: 'Enregistrer (contrôle de révision : 409 si modifié entre-temps)',
        params: idParams,
        body: updateEconomyScenarioSchema,
        response: { 200: scenarioDetailSchema },
      },
    },
    async (request) => {
      const auth = requireAuth(request);
      const access = await resolveScenarioAccess(app, auth, request.params.id);
      if (!access.permissions.edit) throw forbidden();
      const { scenario } = access;
      const { revision, ...changes } = request.body;
      const scope: Scope = scenario.teamId
        ? { teamId: scenario.teamId }
        : { ownerId: scenario.ownerId ?? auth.user.id };
      if (changes.strategyId) await assertStrategyInScope(app, changes.strategyId, scope);

      const ruleSetId = changes.ruleSetId ?? scenario.ruleSet.id;
      if (changes.ruleSetId !== undefined || changes.document !== undefined) {
        const ruleSet =
          changes.ruleSetId !== undefined && changes.ruleSetId !== scenario.ruleSet.id
            ? await publishedRuleSet(app, changes.ruleSetId)
            : await app.db.economyRuleSet.findUniqueOrThrow({ where: { id: ruleSetId } });
        const document = changes.document ?? toScenarioDetail(access).document;
        assertKnownItems(requireRules(ruleSet), document);
      }

      const result = await app.db.economyScenario.updateMany({
        where: { id: scenario.id, revision },
        data: {
          ...(changes.title !== undefined ? { title: changes.title } : {}),
          ...(changes.description !== undefined
            ? { description: changes.description || null }
            : {}),
          ...(changes.strategyId !== undefined ? { strategyId: changes.strategyId } : {}),
          ...(changes.ruleSetId !== undefined ? { ruleSetId: changes.ruleSetId } : {}),
          ...(changes.document !== undefined ? { document: changes.document } : {}),
          updatedById: auth.user.id,
          revision: { increment: 1 },
        },
      });
      if (result.count === 0) {
        throw conflict('Le scénario a été modifié entre-temps', {
          currentRevision: scenario.revision,
        });
      }
      return toScenarioDetail(await resolveScenarioAccess(app, auth, scenario.id));
    },
  );

  app.delete(
    '/:id',
    {
      schema: {
        tags: ['economy'],
        summary: 'Supprimer un scénario',
        params: idParams,
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      const auth = requireAuth(request);
      const access = await resolveScenarioAccess(app, auth, request.params.id);
      if (!access.permissions.delete) throw forbidden();
      await app.db.$transaction(async (tx) => {
        await tx.economyScenario.delete({ where: { id: access.scenario.id } });
        await writeAudit(tx, {
          actorId: auth.user.id,
          action: 'economy.scenario.delete',
          targetType: 'economy_scenario',
          targetId: access.scenario.id,
          metadata: { scope: access.scenario.teamId ? 'team' : 'personal' },
          requestId: request.id,
        });
      });
      return reply.status(204).send(null);
    },
  );
}
