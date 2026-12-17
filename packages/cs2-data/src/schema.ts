import { z } from 'zod';

/**
 * Référentiel cartographique.
 *
 * Toutes les coordonnées sont exprimées dans un repère normalisé
 * (origine en haut à gauche, axe Y vers le bas), indépendant de l'image de
 * fond : un fond peut être remplacé sans invalider les stratégies.
 */
export const COORDINATE_SPACE = { width: 1024, height: 1024 } as const;

const slug = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'identifiant en minuscules et tirets')
  .max(48);

const localizedLabel = z.object({
  fr: z.string().trim().min(1).max(48),
  en: z.string().trim().min(1).max(48),
});

const point = z.tuple([
  z.number().finite().min(0).max(COORDINATE_SPACE.width),
  z.number().finite().min(0).max(COORDINATE_SPACE.height),
]);
export type Point = z.infer<typeof point>;

/** Aire signée (formule du lacet) : nulle pour un polygone dégénéré. */
export function polygonArea(points: readonly Point[]): number {
  let sum = 0;
  points.forEach(([x1, y1], index) => {
    const [x2, y2] = points[(index + 1) % points.length] ?? points[0] ?? [x1, y1];
    sum += x1 * y2 - x2 * y1;
  });
  return sum / 2;
}

const polygon = z
  .array(point)
  .min(3)
  .max(64)
  .refine((points) => Math.abs(polygonArea(points)) >= 16, 'polygone dégénéré (aire < 16)');

export const ZONE_TYPES = ['bombsite', 'ct-spawn', 't-spawn', 'area'] as const;

export const calloutSchema = z.object({
  id: slug,
  label: localizedLabel,
  polygon,
});

export const zoneSchema = z.object({
  id: slug,
  type: z.enum(ZONE_TYPES),
  label: localizedLabel,
  polygon,
});

/** Provenance obligatoire de toute ressource visuelle (fond de carte). */
export const assetSourceSchema = z.object({
  file: z.string().regex(/^[a-z0-9][a-z0-9._/-]*\.(svg|png|webp)$/),
  author: z.string().trim().min(1).max(120),
  source: z.string().url().or(z.literal('original')),
  license: z.string().trim().min(2).max(80),
  verifiedAt: z.iso.date(),
});

const baseMap = z.object({
  id: slug,
  name: localizedLabel,
  coordinateSpace: z.object({
    width: z.literal(COORDINATE_SPACE.width),
    height: z.literal(COORDINATE_SPACE.height),
  }),
  /** Contour praticable, utilisé pour dessiner un fond vectoriel sans image. */
  outline: polygon,
  zones: z.array(zoneSchema).min(1).max(64),
  callouts: z.array(calloutSchema).max(256),
});

/**
 * Carte fictive : n'existe pas dans le jeu, destinée au développement et aux
 * démonstrations. Le libellé « fictive » est affiché dans l'interface.
 */
const fictionalMap = baseMap.extend({
  kind: z.literal('fictional'),
  background: z.null(),
});

/**
 * Carte sous licence : uniquement si les droits de diffusion publique du fond
 * ont été vérifiés (source, licence, date). Aucune ressource Valve par défaut.
 */
const licensedMap = baseMap.extend({
  kind: z.literal('licensed'),
  gameMapId: z.string().regex(/^(de|cs|ar)_[a-z0-9_]+$/),
  background: assetSourceSchema,
});

export const mapDefinitionSchema = z
  .discriminatedUnion('kind', [fictionalMap, licensedMap])
  .superRefine((map, context) => {
    const ids = [...map.zones.map((zone) => zone.id), ...map.callouts.map((callout) => callout.id)];
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id))
        context.addIssue({ code: 'custom', message: `identifiant dupliqué : ${id}` });
      seen.add(id);
    }
    for (const type of ['ct-spawn', 't-spawn'] as const) {
      if (map.zones.filter((zone) => zone.type === type).length !== 1) {
        context.addIssue({ code: 'custom', message: `exactement une zone ${type} attendue` });
      }
    }
    if (!map.zones.some((zone) => zone.type === 'bombsite')) {
      context.addIssue({ code: 'custom', message: 'au moins un site de bombe attendu' });
    }
  });

export type MapDefinition = z.infer<typeof mapDefinitionSchema>;
export type Zone = z.infer<typeof zoneSchema>;
export type Callout = z.infer<typeof calloutSchema>;
