import { COORDINATE_SPACE } from '@pika-tactics/cs2-data';
import { z } from 'zod';
import { safeText } from './common';

/** Nom technique d'une carte du jeu (ex. de_mirage). */
export const gameMapSlugSchema = z
  .string()
  .max(48)
  .regex(/^(de|cs|ar)_[a-z0-9]+(?:_[a-z0-9]+)*$/, 'Nom de carte du jeu attendu (ex. de_mirage)');

/** Toute carte référencée par une stratégie : carte du jeu ou carte intégrée. */
export const mapSlugSchema = z
  .string()
  .min(2)
  .max(48)
  .regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/, 'Identifiant de carte invalide');

const coordinate = z.number().finite().min(0).max(COORDINATE_SPACE.width);

export const MAX_MAP_CALLOUTS = 200;

/** Callout ponctuel placé sur le radar (repère 1024 × 1024). */
export const mapCalloutSchema = z
  .object({
    id: z
      .string()
      .min(1)
      .max(48)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Identifiant de callout invalide'),
    label: z.object({ fr: safeText(1, 40), en: safeText(1, 40) }).strict(),
    x: coordinate,
    y: coordinate,
  })
  .strict();
export type MapCallout = z.infer<typeof mapCalloutSchema>;

export const mapCalloutsSchema = z
  .array(mapCalloutSchema)
  .max(MAX_MAP_CALLOUTS)
  .superRefine((callouts, context) => {
    const seen = new Set<string>();
    for (const callout of callouts) {
      if (seen.has(callout.id)) {
        context.addIssue({ code: 'custom', message: `Callout dupliqué : ${callout.id}` });
      }
      seen.add(callout.id);
    }
  });

const provenanceFields = {
  /** Chemin dans les fichiers du jeu (ex. panorama/images/overheadmaps/de_mirage_radar_psd.png). */
  sourcePath: safeText(3, 255).nullable().optional(),
  gameBuild: z
    .string()
    .trim()
    .max(32)
    .regex(/^[A-Za-z0-9._-]*$/, 'Build invalide')
    .nullable()
    .optional(),
  extractedAt: z.iso.date().nullable().optional(),
};

const calibrationFields = {
  overviewPosX: z.number().finite().min(-100000).max(100000).nullable().optional(),
  overviewPosY: z.number().finite().min(-100000).max(100000).nullable().optional(),
  overviewScale: z.number().finite().positive().max(100).nullable().optional(),
};

export const createGameMapSchema = z
  .object({
    slug: gameMapSlugSchema,
    name: safeText(2, 48),
    ...provenanceFields,
    ...calibrationFields,
  })
  .strict();
export type CreateGameMapInput = z.infer<typeof createGameMapSchema>;

export const updateGameMapSchema = z
  .object({
    name: safeText(2, 48).optional(),
    active: z.boolean().optional(),
    /** Pool Active Duty (v0.8) : pool de veto proposé par défaut, défini par l'administration. */
    activeDuty: z.boolean().optional(),
    callouts: mapCalloutsSchema.optional(),
    ...provenanceFields,
    ...calibrationFields,
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'Aucune modification' });
export type UpdateGameMapInput = z.infer<typeof updateGameMapSchema>;
