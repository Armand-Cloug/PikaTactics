import { createHash } from 'node:crypto';
import type { Database, EconomyRuleSet, Prisma, User } from '@pika-tactics/database';
import {
  DOCUMENTED_KEYS,
  ECONOMY_SIDES,
  economyRulesSchema,
  scenarioDocumentSchema,
  unconfirmedKeys,
  type EconomyRules,
  type RulesDiff,
  type ScenarioDocument,
} from '@pika-tactics/economy-engine';
import { teamRoleHas, type TeamRole } from '@pika-tactics/types';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ApiError, notFound } from '../../lib/errors';
import type { AuthContext } from '../auth/sessions.service';
import { person, personSchema } from '../strategies/strategies.service';
import { displayNameOf } from '../users/users.schemas';

/**
 * Economy Manager (v0.6, ADR 0018) : référentiels économiques versionnés,
 * extraits des fichiers du jeu, et scénarios d'achat. Mêmes règles d'accès
 * que les stratégies : personnel = son propriétaire ; équipe = membres (lecture
 * avec `team.strategies.view`, modification avec `team.strategies.edit`).
 * Un non-membre reçoit 404.
 */

/** Écarts entre référentiels (voir `diffRules`). */
const scalar = z.union([z.string(), z.number(), z.boolean(), z.null()]);
export const rulesDiffSchema = z.object({
  added: z.array(z.string()),
  removed: z.array(z.string()),
  items: z.array(
    z.object({
      id: z.string(),
      field: z.enum(['price', 'killAward', 'sides', 'category', 'slot', 'name']),
      from: z.union([z.string(), z.number()]),
      to: z.union([z.string(), z.number()]),
    }),
  ),
  rules: z.array(z.object({ path: z.string(), from: scalar, to: scalar })),
});

const sourcesSchema = z.object({
  files: z.array(z.object({ path: z.string(), bytes: z.number().int(), crc32: z.number().int() })),
  skipped: z.array(z.object({ id: z.string(), reason: z.string() })),
});
export type RuleSetSources = z.infer<typeof sourcesSchema>;

export const ruleSetSummarySchema = z.object({
  id: z.string(),
  version: z.number().int(),
  status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']),
  gameBuild: z.string().nullable(),
  manifestId: z.string().nullable(),
  extractedAt: z.iso.datetime().nullable(),
  activatedAt: z.iso.datetime().nullable(),
  activatedBy: personSchema,
  createdAt: z.iso.datetime(),
  itemCount: z.number().int(),
  /** Paramètres absents des fichiers du jeu encore à confirmer. */
  unconfirmed: z.array(z.enum(DOCUMENTED_KEYS)),
});

export const ruleSetDetailSchema = ruleSetSummarySchema.extend({
  rules: economyRulesSchema,
  sources: sourcesSchema,
  /** Écarts avec le référentiel actif au moment de l'extraction. */
  changes: rulesDiffSchema,
});

export const adminRuleSetDetailSchema = ruleSetDetailSchema.extend({
  /** Écarts avec le référentiel actif aujourd'hui (null : c'est lui, ou aucun actif). */
  diffFromActive: rulesDiffSchema.nullable(),
  scenarioCount: z.number().int(),
});

type RuleSetRow = EconomyRuleSet & { activatedBy: User | null };
export const ruleSetInclude = { activatedBy: true } as const;

/** Données stockées, revalidées à la lecture. */
export function readRules(value: Prisma.JsonValue): EconomyRules | null {
  const parsed = economyRulesSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function requireRules(row: Pick<EconomyRuleSet, 'data'>): EconomyRules {
  const rules = readRules(row.data);
  if (!rules) throw new ApiError('INTERNAL_ERROR', 'Référentiel économique illisible');
  return rules;
}

function readSources(value: Prisma.JsonValue): RuleSetSources {
  const parsed = sourcesSchema.safeParse(value);
  return parsed.success ? parsed.data : { files: [], skipped: [] };
}

function readDiff(value: Prisma.JsonValue): RulesDiff {
  const parsed = rulesDiffSchema.safeParse(value);
  return parsed.success ? parsed.data : { added: [], removed: [], items: [], rules: [] };
}

export function toRuleSetSummary(row: RuleSetRow) {
  const rules = readRules(row.data);
  return {
    id: row.id,
    version: row.version,
    status: row.status,
    gameBuild: row.gameBuild,
    manifestId: row.manifestId,
    extractedAt: row.extractedAt?.toISOString() ?? null,
    activatedAt: row.activatedAt?.toISOString() ?? null,
    activatedBy: row.activatedBy
      ? { id: row.activatedBy.id, name: displayNameOf(row.activatedBy) }
      : null,
    createdAt: row.createdAt.toISOString(),
    itemCount: rules?.items.length ?? 0,
    unconfirmed: rules ? unconfirmedKeys(rules) : [...DOCUMENTED_KEYS],
  };
}

export function toRuleSetDetail(row: RuleSetRow) {
  return {
    ...toRuleSetSummary(row),
    rules: requireRules(row),
    sources: readSources(row.sources),
    changes: readDiff(row.changes),
  };
}

/** Empreinte des données extraites (détection d'une extraction identique). */
export function rulesHash(rules: EconomyRules): string {
  return createHash('sha256').update(JSON.stringify(rules)).digest('hex');
}

export async function activeRuleSet(db: Database) {
  return db.economyRuleSet.findFirst({ where: { status: 'ACTIVE' }, include: ruleSetInclude });
}

/* ------------------------------------------------------------------------ */
/* Scénarios                                                                */
/* ------------------------------------------------------------------------ */

export const scenarioSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  side: z.enum(ECONOMY_SIDES),
  round: z.number().int(),
  revision: z.number().int(),
  scope: z.discriminatedUnion('type', [
    z.object({ type: z.literal('team'), slug: z.string(), name: z.string() }),
    z.object({ type: z.literal('personal') }),
  ]),
  ruleSet: z.object({
    id: z.string(),
    version: z.number().int(),
    status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']),
  }),
  /** Stratégie associée, si l'utilisateur peut la lire. */
  strategy: z.object({ id: z.string(), title: z.string() }).nullable(),
  author: personSchema,
  updatedBy: personSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const scenarioDetailSchema = scenarioSummarySchema.extend({
  document: scenarioDocumentSchema,
  permissions: z.object({ edit: z.boolean(), delete: z.boolean() }),
});

const personSelect = {
  select: { id: true, displayName: true, personaName: true, steamId64: true },
} as const;

export const scenarioSelect = {
  id: true,
  teamId: true,
  ownerId: true,
  title: true,
  description: true,
  document: true,
  revision: true,
  createdAt: true,
  updatedAt: true,
  team: { select: { slug: true, name: true } },
  ruleSet: { select: { id: true, version: true, status: true } },
  strategy: { select: { id: true, title: true, status: true } },
  author: personSelect,
  updatedBy: personSelect,
} satisfies Prisma.EconomyScenarioSelect;
export type ScenarioRow = Prisma.EconomyScenarioGetPayload<{ select: typeof scenarioSelect }>;

export function readScenarioDocument(value: Prisma.JsonValue): ScenarioDocument | null {
  const parsed = scenarioDocumentSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** `seesDrafts` : les brouillons de stratégie ne sont visibles que des éditeurs. */
export function toScenarioSummary(row: ScenarioRow, seesDrafts: boolean) {
  const document = readScenarioDocument(row.document);
  const strategyVisible = row.strategy && (seesDrafts || row.strategy.status === 'PUBLISHED');
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    side: document?.side ?? 'T',
    round: document?.round ?? 1,
    revision: row.revision,
    scope: row.team
      ? { type: 'team' as const, slug: row.team.slug, name: row.team.name }
      : { type: 'personal' as const },
    ruleSet: row.ruleSet,
    strategy:
      strategyVisible && row.strategy ? { id: row.strategy.id, title: row.strategy.title } : null,
    author: person(row.author),
    updatedBy: person(row.updatedBy),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export interface ScenarioAccess {
  auth: AuthContext;
  scenario: ScenarioRow;
  role: TeamRole | null;
  permissions: { edit: boolean; delete: boolean };
  seesDrafts: boolean;
}

export async function resolveScenarioAccess(
  app: FastifyInstance,
  auth: AuthContext,
  id: string,
): Promise<ScenarioAccess> {
  const scenario = await app.db.economyScenario.findUnique({
    where: { id },
    select: scenarioSelect,
  });
  if (!scenario) throw notFound('Scénario introuvable');
  if (scenario.ownerId) {
    if (scenario.ownerId !== auth.user.id) throw notFound('Scénario introuvable');
    return {
      auth,
      scenario,
      role: null,
      permissions: { edit: true, delete: true },
      seesDrafts: true,
    };
  }
  if (!scenario.teamId) throw notFound('Scénario introuvable');
  const membership = await app.db.teamMember.findUnique({
    where: { teamId_userId: { teamId: scenario.teamId, userId: auth.user.id } },
  });
  if (!membership || !teamRoleHas(membership.role, 'team.strategies.view')) {
    throw notFound('Scénario introuvable');
  }
  const canEdit = teamRoleHas(membership.role, 'team.strategies.edit');
  return {
    auth,
    scenario,
    role: membership.role,
    permissions: { edit: canEdit, delete: canEdit },
    seesDrafts: canEdit,
  };
}

export function toScenarioDetail(access: ScenarioAccess) {
  const document = readScenarioDocument(access.scenario.document);
  if (!document) throw new ApiError('INTERNAL_ERROR', 'Scénario illisible');
  return {
    ...toScenarioSummary(access.scenario, access.seesDrafts),
    document,
    permissions: access.permissions,
  };
}

/** Objets du scénario absents du référentiel (refus explicite plutôt qu'un calcul faux). */
export function unknownItems(rules: EconomyRules, ids: Iterable<string>): string[] {
  const known = new Set(rules.items.map((item) => item.id));
  return [...new Set(ids)].filter((id) => !known.has(id)).sort();
}
