import { MAPS, type MapDefinition, type Point } from '@pika-tactics/cs2-data';
import type { Database, GameMap } from '@pika-tactics/database';
import { mapCalloutsSchema, type MapCallout } from '@pika-tactics/validation';
import { z } from 'zod';

/**
 * Référentiel servi aux utilisateurs : cartes intégrées (fictives, code) +
 * cartes du jeu importées par l'administration (base de données, actives et
 * dotées d'un fond).
 */
const localized = z.object({ fr: z.string(), en: z.string() });
const pointSchema = z.tuple([z.number(), z.number()]);

export const mapCalloutViewSchema = z.object({
  id: z.string(),
  label: localized,
  x: z.number(),
  y: z.number(),
});

export const mapSummarySchema = z.object({
  slug: z.string(),
  name: localized,
  kind: z.enum(['fictional', 'official']),
  /** Pool Active Duty défini par l'administration (v0.8) ; toujours faux pour une carte fictive. */
  activeDuty: z.boolean(),
  background: z
    .object({ url: z.string(), width: z.number().int(), height: z.number().int() })
    .nullable(),
});

export const mapDetailSchema = mapSummarySchema.extend({
  /** Étage inférieur (radar dans le même repère que le principal). */
  lower: z
    .object({ url: z.string(), width: z.number().int(), height: z.number().int() })
    .nullable(),
  callouts: z.array(mapCalloutViewSchema),
  /** Dessin vectoriel (cartes fictives sans image). */
  vector: z
    .object({
      outline: z.array(pointSchema),
      zones: z.array(
        z.object({
          id: z.string(),
          type: z.enum(['bombsite', 'ct-spawn', 't-spawn', 'area']),
          label: localized,
          polygon: z.array(pointSchema),
        }),
      ),
      areas: z.array(z.object({ id: z.string(), polygon: z.array(pointSchema) })),
    })
    .nullable(),
  provenance: z
    .object({
      sourcePath: z.string().nullable(),
      gameBuild: z.string().nullable(),
      extractedAt: z.string().nullable(),
    })
    .nullable(),
  /** Version de la carte (Utility Lab, ADR 0017). */
  version: z.number().int(),
  /** Calibration du radar (coordonnées du jeu → repère), si connue. */
  calibration: z.object({ posX: z.number(), posY: z.number(), scale: z.number() }).nullable(),
});

export type MapSummary = z.infer<typeof mapSummarySchema>;
export type MapDetail = z.infer<typeof mapDetailSchema>;

/** Les cartes intégrées (fictives, dans le code) n'ont qu'une version. */
export const BUILT_IN_MAP_VERSION = 1;

/** Version actuelle de chaque carte (intégrée ou du jeu, active ou non). */
export async function mapVersions(db: Database, slugs: readonly string[]) {
  const versions = new Map<string, number>();
  const unique = [...new Set(slugs)];
  for (const slug of unique) {
    if (MAPS.some((map) => map.id === slug)) versions.set(slug, BUILT_IN_MAP_VERSION);
  }
  const rest = unique.filter((slug) => !versions.has(slug));
  if (rest.length > 0) {
    const rows = await db.gameMap.findMany({
      where: { slug: { in: rest } },
      select: { slug: true, layoutVersion: true },
    });
    for (const row of rows) versions.set(row.slug, row.layoutVersion);
  }
  return versions;
}

function centroid(points: readonly Point[]): { x: number; y: number } {
  const sum = points.reduce((acc, [x, y]) => ({ x: acc.x + x, y: acc.y + y }), { x: 0, y: 0 });
  const count = Math.max(1, points.length);
  return { x: Math.round(sum.x / count), y: Math.round(sum.y / count) };
}

function builtInDetail(map: MapDefinition): MapDetail {
  return {
    slug: map.id,
    name: map.name,
    kind: map.kind === 'fictional' ? 'fictional' : 'official',
    activeDuty: false,
    background: null,
    lower: null,
    callouts: map.callouts.map((callout) => ({
      id: callout.id,
      label: callout.label,
      ...centroid(callout.polygon),
    })),
    vector: {
      outline: map.outline,
      zones: map.zones,
      areas: map.callouts.map((callout) => ({ id: callout.id, polygon: callout.polygon })),
    },
    provenance: null,
    version: BUILT_IN_MAP_VERSION,
    calibration: null,
  };
}

export function backgroundUrl(map: Pick<GameMap, 'slug' | 'backgroundKey'>): string | null {
  if (!map.backgroundKey) return null;
  return `/api/v1/maps/${map.slug}/background?v=${map.backgroundKey.slice(0, 16)}`;
}

export function parseCallouts(value: unknown): MapCallout[] {
  const parsed = mapCalloutsSchema.safeParse(value);
  return parsed.success ? parsed.data : [];
}

function gameMapSummary(map: GameMap): MapSummary {
  const url = backgroundUrl(map);
  return {
    slug: map.slug,
    name: { fr: map.name, en: map.name },
    kind: 'official',
    activeDuty: map.activeDuty,
    background:
      url && map.backgroundWidth && map.backgroundHeight
        ? { url, width: map.backgroundWidth, height: map.backgroundHeight }
        : null,
  };
}

export function gameMapDetail(map: GameMap): MapDetail {
  return {
    ...gameMapSummary(map),
    lower:
      map.lowerKey && map.lowerWidth && map.lowerHeight
        ? {
            url: `/api/v1/maps/${map.slug}/background?level=lower&v=${map.lowerKey.slice(0, 16)}`,
            width: map.lowerWidth,
            height: map.lowerHeight,
          }
        : null,
    callouts: parseCallouts(map.callouts),
    vector: null,
    provenance: {
      sourcePath: map.sourcePath,
      gameBuild: map.gameBuild,
      extractedAt: map.extractedAt ? map.extractedAt.toISOString().slice(0, 10) : null,
    },
    version: map.layoutVersion,
    calibration:
      map.overviewPosX !== null && map.overviewPosY !== null && map.overviewScale
        ? { posX: map.overviewPosX, posY: map.overviewPosY, scale: map.overviewScale }
        : null,
  };
}

/** Carte utilisable par les stratégies : intégrée, ou du jeu active avec fond. */
const usable = { active: true, backgroundKey: { not: null } } as const;

export async function listUsableMaps(db: Database): Promise<MapSummary[]> {
  const official = await db.gameMap.findMany({ where: usable, orderBy: { name: 'asc' } });
  return [...official.map(gameMapSummary), ...MAPS.map(builtInDetail).map(toSummary)];
}

function toSummary(detail: MapDetail): MapSummary {
  return {
    slug: detail.slug,
    name: detail.name,
    kind: detail.kind,
    activeDuty: detail.activeDuty,
    background: detail.background,
  };
}

export async function findUsableMap(db: Database, slug: string): Promise<MapDetail | null> {
  const builtIn = MAPS.find((map) => map.id === slug);
  if (builtIn) return builtInDetail(builtIn);
  const map = await db.gameMap.findFirst({ where: { slug, ...usable } });
  return map ? gameMapDetail(map) : null;
}
