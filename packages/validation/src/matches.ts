import { z } from 'zod';
import { idSchema, safeText } from './common';
import { mapSlugSchema } from './maps';
import { instantSchema, memberIdsSchema } from './training';
import { FORMAT_MAP_COUNT, MATCH_FORMATS, matchVetoSchema, vetoPoolSchema } from './veto';

/**
 * Match Center (v0.8, ADR 0020) : rencontres, roster et disponibilités,
 * veto, préparation, résultat saisi par l'équipe, compte rendu.
 */

export const MATCH_STATUSES = ['SCHEDULED', 'PLAYED', 'CANCELLED'] as const;
export type MatchStatus = (typeof MATCH_STATUSES)[number];

/** Origine d'une carte jouée : choisie par nous, par l'adversaire, ou restante. */
export const MATCH_PICKS = ['US', 'THEM', 'DECIDER'] as const;
export type MatchPick = (typeof MATCH_PICKS)[number];

export const MATCH_SIDES = ['CT', 'T'] as const;
export type MatchSide = (typeof MATCH_SIDES)[number];

export const MATCH_PREP_KINDS = ['STRATEGY', 'PLAYBOOK', 'LINEUP', 'SCENARIO'] as const;
export type MatchPrepKind = (typeof MATCH_PREP_KINDS)[number];

const opponentTagSchema = z
  .string()
  .trim()
  .min(1)
  .max(8)
  .regex(/^[A-Za-z0-9.!?_-]+$/, 'Tag alphanumérique');

const matchFields = {
  opponentName: safeText(1, 64),
  opponentTag: opponentTagSchema.nullable(),
  competition: safeText(1, 80).nullable(),
  scheduledAt: instantSchema,
  format: z.enum(MATCH_FORMATS),
  notes: safeText(0, 5000).nullable(),
};

export const createMatchSchema = z
  .object({
    opponentName: matchFields.opponentName,
    opponentTag: matchFields.opponentTag.optional(),
    competition: matchFields.competition.optional(),
    scheduledAt: matchFields.scheduledAt,
    format: matchFields.format.default('BO1'),
    notes: matchFields.notes.optional(),
    /** Pool de cartes du veto ; par défaut, le pool Active Duty défini par l'administration. */
    pool: vetoPoolSchema.optional(),
    rosterId: idSchema.nullable().optional(),
    participantIds: memberIdsSchema.optional(),
  })
  .strict();
export type CreateMatchInput = z.infer<typeof createMatchSchema>;

export const updateMatchSchema = z
  .object({
    opponentName: matchFields.opponentName.optional(),
    opponentTag: matchFields.opponentTag.optional(),
    competition: matchFields.competition.optional(),
    scheduledAt: matchFields.scheduledAt.optional(),
    format: matchFields.format.optional(),
    notes: matchFields.notes.optional(),
    status: z.enum(MATCH_STATUSES).optional(),
    /** Compte rendu après le match. */
    report: safeText(0, 5000).nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'Aucune modification' });
export type UpdateMatchInput = z.infer<typeof updateMatchSchema>;

export const matchListQuerySchema = z.object({
  from: instantSchema.optional(),
  to: instantSchema.optional(),
  status: z.enum(MATCH_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export const updateMatchVetoSchema = z
  .object({
    veto: matchVetoSchema,
    /** Remplacer des cartes déjà renseignées (scores, lien Leetify) par celles du veto. */
    confirmReplace: z.boolean().default(false),
  })
  .strict();
export type UpdateMatchVetoInput = z.infer<typeof updateMatchVetoSchema>;

const score = z.number().int().min(0).max(99);

/** Sélection manuelle des cartes (sans veto ou après coup). */
export const replaceMatchMapsSchema = z
  .object({
    maps: z
      .array(
        z
          .object({
            mapSlug: mapSlugSchema,
            pickedBy: z.enum(MATCH_PICKS).nullable().default(null),
          })
          .strict(),
      )
      .max(FORMAT_MAP_COUNT.BO5),
    confirmReplace: z.boolean().default(false),
  })
  .strict();
export type ReplaceMatchMapsInput = z.infer<typeof replaceMatchMapsSchema>;

export const updateMatchMapSchema = z
  .object({
    /** Côté de départ de l'équipe. */
    startingSide: z.enum(MATCH_SIDES).nullable().optional(),
    scoreUs: score.nullable().optional(),
    scoreThem: score.nullable().optional(),
    notes: safeText(0, 1000).nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'Aucune modification' });
export type UpdateMatchMapInput = z.infer<typeof updateMatchMapSchema>;

/** Identifiant d'un match Leetify (UUID ou identifiant alphanumérique). */
export const leetifyGameIdInputSchema = z
  .string()
  .regex(/^[A-Za-z0-9-]{1,64}$/, 'Identifiant de match invalide');

export const linkLeetifyMatchSchema = z.object({ gameId: leetifyGameIdInputSchema }).strict();

export const matchResponsibilitySchema = z
  .object({ responsibility: safeText(0, 160).nullable() })
  .strict();

export const createMatchPrepSchema = z
  .object({
    kind: z.enum(MATCH_PREP_KINDS),
    refId: idSchema,
    /** Carte concernée ; null = général. */
    mapSlug: mapSlugSchema.nullable().optional(),
    note: safeText(0, 300).nullable().optional(),
  })
  .strict();
export type CreateMatchPrepInput = z.infer<typeof createMatchPrepSchema>;

export const updateMatchPrepSchema = z
  .object({
    mapSlug: mapSlugSchema.nullable().optional(),
    note: safeText(0, 300).nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'Aucune modification' });

export const agendaQuerySchema = z.object({
  from: instantSchema,
  to: instantSchema,
  team: z.string().max(48).optional(),
});

/**
 * Résultat de la série d'après les scores saisis : cartes gagnées de chaque
 * côté (une carte compte si ses deux scores sont renseignés et différents).
 */
export function seriesScore(maps: readonly { scoreUs: number | null; scoreThem: number | null }[]) {
  let us = 0;
  let them = 0;
  for (const map of maps) {
    if (map.scoreUs === null || map.scoreThem === null) continue;
    if (map.scoreUs > map.scoreThem) us += 1;
    else if (map.scoreThem > map.scoreUs) them += 1;
  }
  return { us, them };
}
