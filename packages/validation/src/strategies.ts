import { boardDocumentSchema, SIDES } from '@pika-tactics/tactical-engine';
import { z } from 'zod';
import { idSchema, safeText, slugSchema } from './common';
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
/**
 * Mise à jour d'une stratégie. `revision` (contrôle de concurrence) est
 * obligatoire pour remplacer le document ; facultative pour les métadonnées
 * (titre, statut…), qui ne touchent pas au document collaboratif (v0.4).
 */
export const updateStrategySchema = z
  .object({
    revision: z.number().int().min(1).optional(),
    title: safeText(2, 80).optional(),
    side: z.enum(SIDES).optional(),
    description: safeText(0, 1000).nullable().optional(),
    tags: strategyTagsSchema.optional(),
    status: z.enum(STRATEGY_STATUSES).optional(),
    document: strategyDocumentSchema.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).some((key) => key !== 'revision'), {
    message: 'Aucune modification',
  })
  .refine((value) => value.document === undefined || value.revision !== undefined, {
    message: 'Révision requise pour remplacer le document',
    path: ['revision'],
  });
export type UpdateStrategyInput = z.infer<typeof updateStrategySchema>;

export const duplicateStrategySchema = z
  .object({
    title: safeText(2, 80),
    /**
     * Espace de destination (v0.4) : même espace par défaut, sinon l'espace
     * personnel ou une équipe (partage d'une stratégie personnelle avec l'équipe).
     */
    target: z
      .discriminatedUnion('kind', [
        z.object({ kind: z.literal('personal') }).strict(),
        z.object({ kind: z.literal('team'), slug: slugSchema }).strict(),
      ])
      .optional(),
  })
  .strict();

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

/** Playbooks : sélections ordonnées de stratégies d'un même espace (v0.4). */
export const PLAYBOOK_LIMITS = { perSpace: 30, items: 100 } as const;

export const createPlaybookSchema = z
  .object({ name: safeText(1, 60), description: safeText(0, 500).optional() })
  .strict();
export type CreatePlaybookInput = z.infer<typeof createPlaybookSchema>;

export const updatePlaybookSchema = z
  .object({
    name: safeText(1, 60).optional(),
    description: safeText(0, 500).nullable().optional(),
    /** Liste complète et ordonnée (remplace la précédente). */
    items: z
      .array(z.object({ strategyId: idSchema, note: safeText(0, 200).optional() }).strict())
      .max(PLAYBOOK_LIMITS.items)
      .refine(
        (items) => new Set(items.map((item) => item.strategyId)).size === items.length,
        'Stratégie en double',
      )
      .optional(),
    /** Lineups du playbook (v0.5), liste complète et ordonnée. */
    lineups: z
      .array(z.object({ lineupId: idSchema, note: safeText(0, 200).optional() }).strict())
      .max(PLAYBOOK_LIMITS.items)
      .refine(
        (items) => new Set(items.map((item) => item.lineupId)).size === items.length,
        'Lineup en double',
      )
      .optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'Aucune modification' });
export type UpdatePlaybookInput = z.infer<typeof updatePlaybookSchema>;

/** Commentaires (v0.4) : par stratégie, réponses sur un niveau. */
export const COMMENT_LIMITS = { perStrategy: 500, body: 1000 } as const;

const boardIdentifier = z.string().regex(/^[A-Za-z0-9_-]{1,32}$/, 'Identifiant invalide');

export const createCommentSchema = z
  .object({
    body: safeText(1, COMMENT_LIMITS.body),
    parentId: idSchema.optional(),
    /** Phase et élément du document concernés (repères facultatifs). */
    phaseId: boardIdentifier.optional(),
    elementId: boardIdentifier.optional(),
  })
  .strict();
export type CreateCommentInput = z.infer<typeof createCommentSchema>;

export const updateCommentSchema = z
  .object({
    body: safeText(1, COMMENT_LIMITS.body).optional(),
    resolved: z.boolean().optional(),
  })
  .strict()
  .refine((value) => value.body !== undefined || value.resolved !== undefined, {
    message: 'Aucune modification',
  });
export type UpdateCommentInput = z.infer<typeof updateCommentSchema>;
