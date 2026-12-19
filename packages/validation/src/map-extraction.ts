import { COORDINATE_SPACE } from '@pika-tactics/cs2-data';
import { economyRulesSchema } from '@pika-tactics/economy-engine';
import { z } from 'zod';
import { safeText } from './common';

/**
 * Contrat entre l'API et le service map-extractor (ADR 0012). Le service
 * n'a accès ni à la base ni au volume des radars : il envoie chaque radar à
 * l'API, qui valide, stocke et journalise.
 */

/** Ce qu'une extraction lit : radars (ADR 0012) ou référentiel économique (ADR 0018). */
export const EXTRACTION_KINDS = ['MAPS', 'ECONOMY'] as const;
export type ExtractionKind = (typeof EXTRACTION_KINDS)[number];

/** Étapes affichées dans l'administration, dans l'ordre d'exécution. */
export const MAP_EXTRACTION_STEPS = [
  'connect',
  'manifest',
  'index',
  'download',
  'decode',
  'import',
] as const;
export type MapExtractionStep = (typeof MAP_EXTRACTION_STEPS)[number];

export const MAP_EXTRACTION_OUTCOMES = ['created', 'updated', 'unchanged', 'failed'] as const;
export type MapExtractionOutcome = (typeof MAP_EXTRACTION_OUTCOMES)[number];

/** Repères officiels lus dans le fichier overview (spawns et sites). */
export const MAP_MARKER_KINDS = ['ct-spawn', 't-spawn', 'bomb-a', 'bomb-b'] as const;
export type MapMarkerKind = (typeof MAP_MARKER_KINDS)[number];

/** Fichiers trouvés mais non importés, avec la raison. */
export const MAP_EXTRACTION_SKIP_REASONS = [
  'LOWER_LEVEL',
  'DECODE_FAILED',
  'INVALID_IMAGE',
  'REJECTED',
] as const;
export type MapExtractionSkipReason = (typeof MAP_EXTRACTION_SKIP_REASONS)[number];

/** Taille maximale d'un radar extrait (les radars du jeu font 80 à 320 Kio). */
export const MAX_EXTRACTED_IMAGE_BYTES = 8 * 1024 * 1024;

const coordinate = z.number().finite().min(0).max(COORDINATE_SPACE.width);
const buildSchema = z
  .string()
  .regex(/^[0-9]{1,20}$/, 'Build Steam attendu (nombre)')
  .max(20);
const manifestIdSchema = z
  .string()
  .regex(/^[0-9]{1,20}$/, 'Identifiant de manifeste attendu (nombre)')
  .max(20);

/** Demande d'extraction par un administrateur. */
export const createMapExtractionSchema = z
  .object({
    activateNew: z.boolean().default(false),
    kind: z.enum(EXTRACTION_KINDS).default('MAPS'),
  })
  .strict();
export type CreateMapExtractionInput = z.infer<typeof createMapExtractionSchema>;

/** Interrogation périodique du service (vaut signal de vie). */
export const extractorClaimSchema = z
  .object({ version: z.string().trim().min(1).max(64) })
  .strict();

export const extractorClaimResponseSchema = z.object({
  job: z
    .object({
      id: z.string(),
      activateNew: z.boolean(),
      kind: z.enum(EXTRACTION_KINDS).default('MAPS'),
    })
    .nullable(),
});
export type ExtractorClaimResponse = z.infer<typeof extractorClaimResponseSchema>;

export const extractorProgressSchema = z
  .object({
    step: z.enum(MAP_EXTRACTION_STEPS),
    done: z.number().int().min(0).max(100_000).optional(),
    total: z.number().int().min(0).max(100_000).optional(),
    gameBuild: buildSchema.optional(),
    manifestId: manifestIdSchema.optional(),
    downloadedBytes: z.number().int().min(0).max(2_000_000_000).optional(),
  })
  .strict();
export type ExtractorProgress = z.infer<typeof extractorProgressSchema>;

export const extractorProgressResponseSchema = z.object({ cancelRequested: z.boolean() });

const extractedImageSchema = z
  .object({
    mime: z.enum(['image/png', 'image/webp']),
    data: z.base64().max(Math.ceil(MAX_EXTRACTED_IMAGE_BYTES / 3) * 4),
  })
  .strict();

export const extractedMapSchema = z
  .object({
    name: safeText(2, 48),
    /** Fichier d'origine dans le jeu (archive VPK + chemin interne). */
    sourcePath: safeText(3, 255),
    gameBuild: buildSchema,
    overview: z
      .object({
        posX: z.number().finite().min(-100000).max(100000),
        posY: z.number().finite().min(-100000).max(100000),
        scale: z.number().finite().positive().max(100),
      })
      .strict()
      .nullable(),
    markers: z
      .array(z.object({ kind: z.enum(MAP_MARKER_KINDS), x: coordinate, y: coordinate }).strict())
      .max(MAP_MARKER_KINDS.length),
    image: extractedImageSchema,
    /** Étage inférieur (`<carte>_lower`), même repère que le radar principal. */
    lower: z
      .object({ sourcePath: safeText(3, 255), image: extractedImageSchema })
      .strict()
      .nullable()
      .default(null),
  })
  .strict();
export type ExtractedMapInput = z.infer<typeof extractedMapSchema>;

export const extractedMapResponseSchema = z.object({ outcome: z.enum(MAP_EXTRACTION_OUTCOMES) });

/** Référentiel économique extrait (tâche ECONOMY) : enregistré en brouillon par l'API. */
export const extractedEconomySchema = z
  .object({
    gameBuild: buildSchema,
    manifestId: manifestIdSchema,
    rules: economyRulesSchema,
    sources: z
      .array(
        z
          .object({
            path: safeText(3, 255),
            bytes: z.number().int().min(0).max(100_000_000),
            crc32: z.number().int().min(0).max(0xffffffff),
          })
          .strict(),
      )
      .min(1)
      .max(10),
    skipped: z
      .array(
        z
          .object({
            id: z.string().regex(/^[a-z0-9_]{1,64}$/),
            reason: z.string().trim().min(1).max(80),
          })
          .strict(),
      )
      .max(100),
  })
  .strict();
export type ExtractedEconomyInput = z.infer<typeof extractedEconomySchema>;

export const extractedEconomyResponseSchema = z.object({
  outcome: z.enum(['created', 'unchanged']),
  version: z.number().int(),
});

export const extractorFinishSchema = z
  .object({
    status: z.enum(['SUCCEEDED', 'FAILED', 'CANCELLED']),
    error: z.string().trim().max(500).optional(),
    skipped: z
      .array(
        z
          .object({
            name: z.string().regex(/^[a-z0-9_]{1,80}$/),
            reason: z.enum(MAP_EXTRACTION_SKIP_REASONS),
          })
          .strict(),
      )
      .max(200)
      .default([]),
  })
  .strict();
export type ExtractorFinishInput = z.infer<typeof extractorFinishSchema>;
