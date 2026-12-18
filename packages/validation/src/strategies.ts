import { boardDocumentSchema, SIDES } from '@pika-tactics/tactical-engine';
import { z } from 'zod';
import { safeText } from './common';
import { mapSlugSchema } from './maps';

export const STRATEGY_STATUSES = ['DRAFT', 'PUBLISHED'] as const;
export type StrategyStatus = (typeof STRATEGY_STATUSES)[number];

/** Taille maximale du document sérialisé (octets UTF-8). */
export const MAX_STRATEGY_DOCUMENT_BYTES = 512 * 1024;

export const strategyTagSchema = z
  .string()
  .transform((value) => value.normalize('NFC').trim().toLowerCase())
  .pipe(
    z
      .string()
      .min(1)
      .max(24)
      .regex(/^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u, 'Tag invalide'),
  );

export const strategyTagsSchema = z
  .array(strategyTagSchema)
  .max(8)
  .transform((tags) => [...new Set(tags)]);

export const strategyDocumentSchema = boardDocumentSchema.refine(
  (document) =>
    new TextEncoder().encode(JSON.stringify(document)).length <= MAX_STRATEGY_DOCUMENT_BYTES,
  { message: 'Document trop volumineux' },
);

export const createStrategySchema = z
  .object({
    title: safeText(2, 80),
    mapSlug: mapSlugSchema,
    side: z.enum(SIDES),
    description: safeText(0, 1000).optional(),
    tags: strategyTagsSchema.optional(),
    document: strategyDocumentSchema.optional(),
  })
  .strict();
export type CreateStrategyInput = z.infer<typeof createStrategySchema>;

/**
 * Mise à jour avec contrôle de concurrence optimiste : `revision` doit être
 * la révision lue ; sinon l'API répond 409 avec la révision courante.
 */
export const updateStrategySchema = z
  .object({
    revision: z.number().int().min(1),
    title: safeText(2, 80).optional(),
    side: z.enum(SIDES).optional(),
    description: safeText(0, 1000).nullable().optional(),
    tags: strategyTagsSchema.optional(),
    status: z.enum(STRATEGY_STATUSES).optional(),
    document: strategyDocumentSchema.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 1, { message: 'Aucune modification' });
export type UpdateStrategyInput = z.infer<typeof updateStrategySchema>;

export const duplicateStrategySchema = z.object({ title: safeText(2, 80) }).strict();

/** Versions nommées par stratégie (v0.3), restaurations automatiques comprises. */
export const MAX_STRATEGY_VERSIONS = 50;

export const createStrategyVersionSchema = z.object({ name: safeText(1, 80) }).strict();
export type CreateStrategyVersionInput = z.infer<typeof createStrategyVersionSchema>;

export const restoreStrategyVersionSchema = z
  .object({ revision: z.number().int().min(1) })
  .strict();

export const strategyListQuerySchema = z.object({
  mapSlug: mapSlugSchema.optional(),
  side: z.enum(SIDES).optional(),
  status: z.enum(STRATEGY_STATUSES).optional(),
  q: z.string().trim().max(80).optional(),
});
