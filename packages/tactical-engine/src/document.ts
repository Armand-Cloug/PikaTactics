import { COORDINATE_SPACE } from '@pika-tactics/cs2-data';
import { z } from 'zod';

/**
 * Document tactique (Tactical Board), version 2.
 *
 * Coordonnées dans le repère normalisé du référentiel (1024 × 1024, origine en
 * haut à gauche) : indépendantes de l'image de fond. Ordre d'affichage : les
 * calques du premier (dessous) au dernier (dessus), puis les éléments d'un
 * calque dans l'ordre du tableau.
 *
 * Timeline (v2, ADR 0013) : les éléments décrivent l'état de base ; chaque
 * phase porte des images clés (position, orientation, visibilité) qui
 * s'appliquent à partir de cette phase. L'état à la phase k est l'état de base
 * complété par les images clés des phases 0 à k (la dernière valeur l'emporte).
 * Un document v1 (sans phases) est converti à la lecture en une phase unique.
 */
export const BOARD_SIZE = COORDINATE_SPACE.width;
export const DOCUMENT_SCHEMA_VERSION = 2;

export const DOCUMENT_LIMITS = {
  layers: 12,
  elements: 600,
  pathPoints: 400,
  text: 160,
  label: 4,
  phases: 24,
  phaseName: 40,
  /** Variantes (lignes alternatives à partir d'une phase de la ligne principale). */
  branches: 8,
  phaseNotes: 1000,
  /** Durée de la transition vers une phase (ms). */
  phaseDuration: { min: 0, max: 30_000, default: 2000 },
} as const;

/**
 * Étages d'une carte : `main` (radar principal) et `lower` (niveau inférieur,
 * `de_nuke_lower`…). Un élément sans étage est sur `main`.
 */
export const MAP_LEVELS = ['main', 'lower'] as const;
export type MapLevel = (typeof MAP_LEVELS)[number];

/** Types dont la position et l'orientation peuvent varier d'une phase à l'autre. */
export const ANIMATED_TYPES = ['player', 'object', 'text', 'zone'] as const;
/** Identifiant et nom de la phase créée lors de la conversion d'un document v1. */
export const MIGRATED_PHASE = { id: 'phase-1', name: 'Phase 1' } as const;

export const SIDES = ['T', 'CT'] as const;
export type Side = (typeof SIDES)[number];

export const COLORS = ['amber', 'ct', 't', 'white', 'red', 'green', 'violet'] as const;
export type BoardColor = (typeof COLORS)[number];

export const OBJECT_KINDS = ['bomb', 'defuse-kit', 'marker'] as const;
export type ObjectKind = (typeof OBJECT_KINDS)[number];

export const GRENADE_KINDS = ['smoke', 'flash', 'molotov', 'he', 'decoy'] as const;
export type GrenadeKind = (typeof GRENADE_KINDS)[number];

export const ELEMENT_TYPES = ['player', 'object', 'grenade', 'path', 'text', 'zone'] as const;
export type ElementType = (typeof ELEMENT_TYPES)[number];

const identifier = z.string().regex(/^[A-Za-z0-9_-]{1,32}$/, 'Identifiant invalide');
const coordinate = z.number().finite().min(0).max(BOARD_SIZE);

/** Texte court sur une ligne, sans caractères de contrôle. */
function plainText(min: number, max: number) {
  return z
    .string()
    .max(max * 2)
    .transform((value) => value.normalize('NFC').trim())
    .pipe(
      z
        .string()
        .min(min)
        .max(max)
        // eslint-disable-next-line no-control-regex
        .refine((value) => !/[\u0000-\u001F\u007F]/.test(value), {
          message: 'Caractères de contrôle interdits',
        }),
    );
}

/** Texte sur plusieurs lignes (notes), sans autre caractère de contrôle. */
function multilineText(max: number) {
  return z
    .string()
    .max(max * 2)
    .transform((value) => value.normalize('NFC').replace(/\r\n?/g, '\n').trim())
    .pipe(
      z
        .string()
        .max(max)
        // eslint-disable-next-line no-control-regex
        .refine((value) => !/[\u0000-\u0009\u000B-\u001F\u007F]/.test(value), {
          message: 'Caractères de contrôle interdits',
        }),
    );
}

export const layerSchema = z
  .object({
    id: identifier,
    name: plainText(1, 40),
    visible: z.boolean(),
    locked: z.boolean(),
  })
  .strict();

const base = {
  id: identifier,
  layerId: identifier,
  /** Étage (absent : radar principal). */
  level: z.enum(MAP_LEVELS).optional(),
};

export const playerSchema = z
  .object({
    ...base,
    type: z.literal('player'),
    side: z.enum(SIDES),
    label: plainText(0, DOCUMENT_LIMITS.label),
    x: coordinate,
    y: coordinate,
    /** Orientation en degrés (0 = vers le haut, sens horaire) ; null = aucune. */
    rotation: z.number().int().min(0).max(359).nullable(),
  })
  .strict();

export const objectSchema = z
  .object({
    ...base,
    type: z.literal('object'),
    kind: z.enum(OBJECT_KINDS),
    x: coordinate,
    y: coordinate,
  })
  .strict();

export const grenadeSchema = z
  .object({
    ...base,
    type: z.literal('grenade'),
    kind: z.enum(GRENADE_KINDS),
    /** Point d'impact. */
    x: coordinate,
    y: coordinate,
    /** Position du lanceur (trajectoire tracée jusqu'à l'impact) ; null = impact seul. */
    from: z.object({ x: coordinate, y: coordinate }).strict().nullable(),
    /** Lineup de l'Utility Lab liée (v0.5) : même espace que la stratégie. */
    lineupId: z
      .string()
      .regex(/^[a-z0-9]{20,32}$/)
      .optional(),
  })
  .strict();

export const pathSchema = z
  .object({
    ...base,
    type: z.literal('path'),
    /** Suite x0, y0, x1, y1… (au moins deux points). */
    points: z
      .array(coordinate)
      .min(4)
      .max(DOCUMENT_LIMITS.pathPoints * 2)
      .refine((points) => points.length % 2 === 0, 'Nombre de coordonnées impair'),
    color: z.enum(COLORS),
    width: z.number().int().min(1).max(12),
    dashed: z.boolean(),
    arrow: z.boolean(),
  })
  .strict();

export const textSchema = z
  .object({
    ...base,
    type: z.literal('text'),
    x: coordinate,
    y: coordinate,
    text: plainText(1, DOCUMENT_LIMITS.text),
    color: z.enum(COLORS),
    size: z.number().int().min(10).max(48),
  })
  .strict();

export const zoneSchema = z
  .object({
    ...base,
    type: z.literal('zone'),
    x: coordinate,
    y: coordinate,
    radius: z
      .number()
      .finite()
      .min(4)
      .max(BOARD_SIZE / 2),
    color: z.enum(COLORS),
  })
  .strict();

export const elementSchema = z.discriminatedUnion('type', [
  playerSchema,
  objectSchema,
  grenadeSchema,
  pathSchema,
  textSchema,
  zoneSchema,
]);

/** Image clé d'un élément dans une phase (seuls les champs présents s'appliquent). */
export const keyframeSchema = z
  .object({
    x: coordinate.optional(),
    y: coordinate.optional(),
    rotation: z.number().int().min(0).max(359).nullable().optional(),
    hidden: z.boolean().optional(),
    level: z.enum(MAP_LEVELS).optional(),
  })
  .strict();

export const phaseSchema = z
  .object({
    id: identifier,
    name: plainText(1, DOCUMENT_LIMITS.phaseName),
    /** Durée de la transition depuis la phase précédente (ignorée pour la première). */
    duration: z
      .number()
      .int()
      .min(DOCUMENT_LIMITS.phaseDuration.min)
      .max(DOCUMENT_LIMITS.phaseDuration.max),
    notes: multilineText(DOCUMENT_LIMITS.phaseNotes),
    keyframes: z.record(identifier, keyframeSchema),
  })
  .strict();

/**
 * Variante : suite de phases alternative qui part d'une phase de la ligne
 * principale (les phases jusqu'à celle-ci incluse sont communes).
 */
export const branchSchema = z
  .object({
    id: identifier,
    name: plainText(1, DOCUMENT_LIMITS.phaseName),
    fromPhaseId: identifier,
    phases: z.array(phaseSchema).min(1).max(DOCUMENT_LIMITS.phases),
  })
  .strict();

const documentV2Schema = z
  .object({
    schemaVersion: z.literal(DOCUMENT_SCHEMA_VERSION),
    layers: z.array(layerSchema).min(1).max(DOCUMENT_LIMITS.layers),
    elements: z.array(elementSchema).max(DOCUMENT_LIMITS.elements),
    phases: z.array(phaseSchema).min(1).max(DOCUMENT_LIMITS.phases),
    branches: z.array(branchSchema).max(DOCUMENT_LIMITS.branches).default([]),
  })
  .strict()
  .superRefine((document, context) => {
    const ids = new Set<string>();
    const branchPhases = document.branches.flatMap((branch) => branch.phases);
    for (const item of [
      ...document.layers,
      ...document.elements,
      ...document.phases,
      ...document.branches,
      ...branchPhases,
    ]) {
      if (ids.has(item.id)) {
        context.addIssue({ code: 'custom', message: `Identifiant dupliqué : ${item.id}` });
      }
      ids.add(item.id);
    }
    const layerIds = new Set(document.layers.map((layer) => layer.id));
    for (const element of document.elements) {
      if (!layerIds.has(element.layerId)) {
        context.addIssue({
          code: 'custom',
          message: `Calque inconnu pour l’élément ${element.id}`,
        });
      }
    }
    const mainIds = new Set(document.phases.map((phase) => phase.id));
    for (const branch of document.branches) {
      if (!mainIds.has(branch.fromPhaseId)) {
        context.addIssue({
          code: 'custom',
          message: `Phase de départ inconnue pour la variante ${branch.id}`,
        });
      }
    }
    const types = new Map(document.elements.map((element) => [element.id, element.type]));
    for (const phase of [...document.phases, ...branchPhases]) {
      for (const [elementId, keyframe] of Object.entries(phase.keyframes)) {
        const type = types.get(elementId);
        if (!type) {
          context.addIssue({
            code: 'custom',
            message: `Image clé sans élément : ${elementId} (${phase.id})`,
          });
          continue;
        }
        const animated = (ANIMATED_TYPES as readonly string[]).includes(type);
        const moves = keyframe.x !== undefined || keyframe.y !== undefined;
        if ((moves && !animated) || (keyframe.rotation !== undefined && type !== 'player')) {
          context.addIssue({
            code: 'custom',
            message: `Propriété non animable pour ${elementId} (${type})`,
          });
        }
      }
    }
  });

/** Convertit un document v1 (sans phases) : une phase unique, sans image clé. */
export function upgradeDocument(value: unknown): unknown {
  if (
    typeof value === 'object' &&
    value !== null &&
    (value as { schemaVersion?: unknown }).schemaVersion === 1 &&
    !('phases' in value)
  ) {
    return {
      ...value,
      schemaVersion: DOCUMENT_SCHEMA_VERSION,
      phases: [
        {
          ...MIGRATED_PHASE,
          duration: DOCUMENT_LIMITS.phaseDuration.default,
          notes: '',
          keyframes: {},
        },
      ],
    };
  }
  return value;
}

/** Schéma du document : accepte un document v1 ou v2, produit toujours un v2. */
export const boardDocumentSchema = z.preprocess(upgradeDocument, documentV2Schema);

export type Layer = z.infer<typeof layerSchema>;
export type PlayerElement = z.infer<typeof playerSchema>;
export type ObjectElement = z.infer<typeof objectSchema>;
export type GrenadeElement = z.infer<typeof grenadeSchema>;
export type PathElement = z.infer<typeof pathSchema>;
export type TextElement = z.infer<typeof textSchema>;
export type ZoneElement = z.infer<typeof zoneSchema>;
export type BoardElement = z.infer<typeof elementSchema>;
export type Keyframe = z.infer<typeof keyframeSchema>;
export type Phase = z.infer<typeof phaseSchema>;
export type Branch = z.infer<typeof branchSchema>;
export type BoardDocument = z.infer<typeof documentV2Schema>;

/** Identifiant aléatoire court (Web Crypto : navigateur et Node 22). */
export function createId(): string {
  const bytes = new Uint8Array(9);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(36).padStart(2, '0'))
    .join('')
    .slice(0, 16);
}

export interface DefaultLayerNames {
  players: string;
  utility: string;
  notes: string;
  /** Nom de la première phase (« Phase 1 » par défaut). */
  phase?: string;
}

export function createPhase(
  name: string,
  duration: number = DOCUMENT_LIMITS.phaseDuration.default,
): Phase {
  return { id: createId(), name, duration, notes: '', keyframes: {} };
}

export function createDefaultDocument(names: DefaultLayerNames): BoardDocument {
  return {
    schemaVersion: DOCUMENT_SCHEMA_VERSION,
    layers: [
      { id: createId(), name: names.notes, visible: true, locked: false },
      { id: createId(), name: names.utility, visible: true, locked: false },
      { id: createId(), name: names.players, visible: true, locked: false },
    ],
    elements: [],
    phases: [createPhase(names.phase ?? MIGRATED_PHASE.name)],
    branches: [],
  };
}

export function clampCoordinate(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(BOARD_SIZE, Math.max(0, Math.round(value * 10) / 10));
}

/** Lineups liées par les grenades du document (identifiants uniques). */
export function linkedLineupIds(document: BoardDocument): string[] {
  const ids = new Set<string>();
  for (const element of document.elements) {
    if (element.type === 'grenade' && element.lineupId) ids.add(element.lineupId);
  }
  return [...ids];
}
