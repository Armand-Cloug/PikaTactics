import {
  DOCUMENTED_KEYS,
  ECONOMY_SIDES,
  documentedInputSchema,
  scenarioDocumentSchema,
} from '@pika-tactics/economy-engine';
import { z } from 'zod';
import { idSchema, safeText } from './common';

/** Quotas des scénarios économiques (Economy Manager, v0.6). */
export const ECONOMY_LIMITS = {
  perTeam: 200,
  perPersonal: 100,
} as const;

/** Confirmation d'un paramètre absent des fichiers du jeu (ADR 0018). */
export const confirmDocumentedSchema = z
  .object({
    key: z.enum(DOCUMENTED_KEYS),
    value: documentedInputSchema,
    source: safeText(3, 300),
  })
  .strict();
export type ConfirmDocumentedInput = z.infer<typeof confirmDocumentedSchema>;

/** Activation : le numéro de version est ressaisi (confirmation explicite). */
export const activateRuleSetSchema = z.object({ confirmVersion: z.number().int().min(1) }).strict();

export const createEconomyScenarioSchema = z
  .object({
    title: safeText(2, 80),
    description: safeText(0, 500).nullable().optional(),
    side: z.enum(ECONOMY_SIDES),
    strategyId: idSchema.nullable().optional(),
  })
  .strict();
export type CreateEconomyScenarioInput = z.infer<typeof createEconomyScenarioSchema>;

export const updateEconomyScenarioSchema = z
  .object({
    revision: z.number().int().min(1),
    title: safeText(2, 80).optional(),
    description: safeText(0, 500).nullable().optional(),
    strategyId: idSchema.nullable().optional(),
    /** Passer à un autre référentiel publié (en général : l'actif). */
    ruleSetId: idSchema.optional(),
    document: scenarioDocumentSchema.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).some((key) => key !== 'revision'), {
    message: 'Aucune modification',
  });
export type UpdateEconomyScenarioInput = z.infer<typeof updateEconomyScenarioSchema>;

export const economyScenarioListQuerySchema = z
  .object({ strategyId: idSchema.optional() })
  .strict();
