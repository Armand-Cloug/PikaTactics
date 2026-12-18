import { COORDINATE_SPACE } from '@pika-tactics/cs2-data';
import { z } from 'zod';
import { safeText, slugSchema } from './common';
import { mapSlugSchema } from './maps';
import { STRATEGY_STATUSES, strategyTagsSchema } from './strategies';

/**
 * Utility Lab (v0.5, ADR 0017) : lineups de grenades par carte et version de
 * carte. Positions dans le repère 1024 × 1024 du référentiel.
 */
export const GRENADE_TYPES = ['SMOKE', 'FLASH', 'HE', 'MOLOTOV', 'INCENDIARY', 'DECOY'] as const;
export type GrenadeType = (typeof GRENADE_TYPES)[number];
export const LINEUP_SIDES = ['T', 'CT', 'BOTH'] as const;
export const LINEUP_DIFFICULTIES = ['EASY', 'MEDIUM', 'HARD'] as const;
export const LINEUP_MOVEMENTS = ['STAND', 'CROUCH', 'JUMP', 'WALK', 'RUN', 'RUN_JUMP'] as const;
export const LINEUP_CLICKS = ['LEFT', 'RIGHT', 'BOTH'] as const;
export const LINEUP_VERIFICATIONS = ['UNVERIFIED', 'VERIFIED', 'BROKEN'] as const;
export type LineupVerification = (typeof LINEUP_VERIFICATIONS)[number];
/** Filtre : statut stocké, ou « à revérifier » (vérifiée sur une version antérieure). */
export const LINEUP_VERIFICATION_FILTERS = [...LINEUP_VERIFICATIONS, 'OUTDATED'] as const;
export const MAP_FLOORS = ['MAIN', 'LOWER'] as const;
export const LINEUP_MEDIA_KINDS = ['POSITION', 'AIM', 'RESULT', 'OTHER'] as const;
export type LineupMediaKind = (typeof LINEUP_MEDIA_KINDS)[number];

export const LINEUP_LIMITS = {
  perTeam: 1000,
  perPersonal: 300,
  /** Captures par lineup. */
  media: 6,
  /** Taille d'une capture (après retrait des métadonnées). */
  mediaBytes: 4 * 1024 * 1024,
  mediaSize: { min: 64, max: 4096, pixels: 16_777_216 },
  /** Espace total des captures par espace (équipe / personnel). */
  storage: { team: 256 * 1024 * 1024, personal: 64 * 1024 * 1024 },
} as const;

const coordinate = z.number().finite().min(0).max(COORDINATE_SPACE.width);

export const lineupPointSchema = z
  .object({ x: coordinate, y: coordinate, floor: z.enum(MAP_FLOORS).default('MAIN') })
  .strict();
export type LineupPoint = z.infer<typeof lineupPointSchema>;

const NUMBER = String.raw`-?\d{1,6}(?:\.\d{1,6})?`;
const SETPOS_PATTERN = new RegExp(
  String.raw`^setpos(?:_exact)? (${NUMBER}) (${NUMBER}) (${NUMBER})(?: ?; ?setang (${NUMBER}) (${NUMBER})(?: (${NUMBER}))?)? ?;?$`,
);

export interface SetposCommand {
  x: number;
  y: number;
  z: number;
  pitch: number | null;
  yaw: number | null;
}

/** Lit une commande `setpos x y z;setang pitch yaw roll` (sortie de `getpos`). */
export function parseSetpos(value: string): SetposCommand | null {
  const normalized = value.trim().toLowerCase().replace(/\s+/g, ' ');
  const match = SETPOS_PATTERN.exec(normalized);
  if (!match) return null;
  const read = (index: number) => (match[index] === undefined ? null : Number(match[index]));
  return {
    x: read(1) ?? 0,
    y: read(2) ?? 0,
    z: read(3) ?? 0,
    pitch: read(4),
    yaw: read(5),
  };
}

export const setposSchema = z
  .string()
  .transform((value) => value.trim().replace(/\s+/g, ' '))
  .pipe(
    z
      .string()
      .max(160)
      .refine((value) => parseSetpos(value) !== null, 'Commande setpos invalide'),
  );

/**
 * Coordonnées du jeu → repère du radar (fichier overview : origine pos_x /
 * pos_y en haut à gauche, `scale` unités par pixel d'un radar de 1024 px).
 */
export function worldToRadar(
  world: { x: number; y: number },
  calibration: { posX: number; posY: number; scale: number },
): { x: number; y: number } | null {
  if (!(calibration.scale > 0)) return null;
  const x = (world.x - calibration.posX) / calibration.scale;
  const y = (calibration.posY - world.y) / calibration.scale;
  if (x < 0 || y < 0 || x > COORDINATE_SPACE.width || y > COORDINATE_SPACE.height) return null;
  return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
}

const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

/**
 * Lien vidéo ou externe : HTTPS, sans identifiants, vers un nom de domaine
 * public (pas d'adresse IP ni de nom local). Jamais chargé par le serveur ;
 * affiché comme lien externe avec son domaine.
 */
export const externalLinkSchema = z
  .string()
  .trim()
  .max(500)
  .pipe(z.url())
  .refine((value) => {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      host.includes('.') &&
      !host.startsWith('[') &&
      !IPV4.test(host) &&
      !host.endsWith('.local') &&
      !host.endsWith('.internal') &&
      !host.endsWith('.localhost')
    );
  }, 'Lien HTTPS public attendu');

const lineupFields = {
  title: safeText(2, 80),
  description: safeText(0, 500).nullable(),
  side: z.enum(LINEUP_SIDES),
  grenade: z.enum(GRENADE_TYPES),
  difficulty: z.enum(LINEUP_DIFFICULTIES),
  movement: z.enum(LINEUP_MOVEMENTS),
  click: z.enum(LINEUP_CLICKS),
  throw: lineupPointSchema,
  landing: lineupPointSchema,
  throwSpot: safeText(0, 120).nullable(),
  aim: safeText(0, 300).nullable(),
  instructions: safeText(0, 2000).nullable(),
  setpos: setposSchema.or(z.literal('')).nullable(),
  videoUrl: externalLinkSchema.or(z.literal('')).nullable(),
  tags: strategyTagsSchema,
};

export const createLineupSchema = z
  .object({
    ...lineupFields,
    mapSlug: mapSlugSchema,
    description: lineupFields.description.optional(),
    difficulty: lineupFields.difficulty.optional(),
    movement: lineupFields.movement.optional(),
    click: lineupFields.click.optional(),
    throwSpot: lineupFields.throwSpot.optional(),
    aim: lineupFields.aim.optional(),
    instructions: lineupFields.instructions.optional(),
    setpos: lineupFields.setpos.optional(),
    videoUrl: lineupFields.videoUrl.optional(),
    tags: lineupFields.tags.optional(),
  })
  .strict();
export type CreateLineupInput = z.infer<typeof createLineupSchema>;

/** Champs qui décrivent le lancer : les modifier remet la vérification à zéro. */
export const LINEUP_GAMEPLAY_FIELDS = [
  'grenade',
  'movement',
  'click',
  'throw',
  'landing',
  'setpos',
] as const;

export const updateLineupSchema = z
  .object({
    title: lineupFields.title.optional(),
    description: lineupFields.description.optional(),
    side: lineupFields.side.optional(),
    grenade: lineupFields.grenade.optional(),
    difficulty: lineupFields.difficulty.optional(),
    movement: lineupFields.movement.optional(),
    click: lineupFields.click.optional(),
    throw: lineupFields.throw.optional(),
    landing: lineupFields.landing.optional(),
    throwSpot: lineupFields.throwSpot.optional(),
    aim: lineupFields.aim.optional(),
    instructions: lineupFields.instructions.optional(),
    setpos: lineupFields.setpos.optional(),
    videoUrl: lineupFields.videoUrl.optional(),
    tags: lineupFields.tags.optional(),
    status: z.enum(STRATEGY_STATUSES).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'Aucune modification' });
export type UpdateLineupInput = z.infer<typeof updateLineupSchema>;

/**
 * Vérification déclarée : « testée en jeu » sur la version actuelle de la
 * carte, « ne fonctionne plus », ou retour à « déclarative ».
 */
export const verifyLineupSchema = z
  .object({
    status: z.enum(LINEUP_VERIFICATIONS),
    note: safeText(0, 200).optional(),
  })
  .strict();

export const duplicateLineupSchema = z
  .object({
    title: safeText(2, 80),
    target: z
      .discriminatedUnion('kind', [
        z.object({ kind: z.literal('personal') }).strict(),
        z.object({ kind: z.literal('team'), slug: slugSchema }).strict(),
      ])
      .optional(),
  })
  .strict();

export const lineupListQuerySchema = z.object({
  mapSlug: mapSlugSchema.optional(),
  side: z.enum(LINEUP_SIDES).optional(),
  grenade: z.enum(GRENADE_TYPES).optional(),
  difficulty: z.enum(LINEUP_DIFFICULTIES).optional(),
  verification: z.enum(LINEUP_VERIFICATION_FILTERS).optional(),
  status: z.enum(STRATEGY_STATUSES).optional(),
  favorite: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  tag: z.string().trim().toLowerCase().max(24).optional(),
  q: z.string().trim().max(80).optional(),
  sort: z.enum(['updated', 'title']).default('updated'),
});
export type LineupListQuery = z.infer<typeof lineupListQuerySchema>;

export const lineupMediaQuerySchema = z.object({
  kind: z.enum(LINEUP_MEDIA_KINDS).default('OTHER'),
});

export const updateLineupMediaSchema = z
  .object({
    kind: z.enum(LINEUP_MEDIA_KINDS).optional(),
    caption: safeText(0, 120).nullable().optional(),
    /** Nouvelle place (0 = première). */
    position: z
      .number()
      .int()
      .min(0)
      .max(LINEUP_LIMITS.media - 1)
      .optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'Aucune modification' });
