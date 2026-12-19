import type { Prisma, Database, MapExtractionJob, User } from '@pika-tactics/database';
import {
  EXTRACTION_KINDS,
  MAP_EXTRACTION_OUTCOMES,
  MAP_EXTRACTION_SKIP_REASONS,
  MAP_EXTRACTION_STEPS,
  type ExtractedMapInput,
  type MapCallout,
  type MapExtractionOutcome,
  type MapMarkerKind,
} from '@pika-tactics/validation';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import type { AssetStore } from '../../lib/asset-store';
import type { ImageInfo } from '../../lib/images';
import { displayNameOf } from '../users/users.schemas';
import { releaseBackground } from './backgrounds';
import { parseCallouts } from './maps.service';

/**
 * Extraction automatique des radars (ADR 0012). Le service map-extractor
 * interroge l'API ; il n'a accès ni à la base ni au volume des radars.
 * Un seul service map-extractor par environnement est prévu ; plusieurs
 * instances restent sûres (prise en charge atomique d'une extraction à la fois).
 */

/** Signal de vie du service, renouvelé à chaque interrogation (toutes les 5 s). */
export const EXTRACTOR_HEARTBEAT_KEY = 'pika:map-extractor:heartbeat';
export const EXTRACTOR_HEARTBEAT_TTL_SECONDS = 45;
/**
 * Sans nouvelle d'une extraction en cours pendant ce délai, elle est déclarée
 * interrompue (le service envoie un signal au moins toutes les 15 s).
 */
export const STALE_JOB_MS = 60_000;
export const JOB_HISTORY = 10;

/** Codes d'erreur posés par l'API (les erreurs du service sont des textes techniques). */
export const EXTRACTION_ERROR_CODES = {
  interrupted: 'INTERRUPTED',
} as const;

const ACTIVE_STATUSES = ['QUEUED', 'RUNNING'] as const;
export const activeJobWhere = { status: { in: [...ACTIVE_STATUSES] } };

const heartbeatSchema = z.object({ version: z.string().max(64), at: z.iso.datetime() });

export async function recordHeartbeat(redis: Redis, version: string): Promise<void> {
  await redis.set(
    EXTRACTOR_HEARTBEAT_KEY,
    JSON.stringify({ version, at: new Date().toISOString() }),
    'EX',
    EXTRACTOR_HEARTBEAT_TTL_SECONDS,
  );
}

/** Prolonge le signal de vie pendant une extraction (sans changer la version annoncée). */
export async function touchHeartbeat(redis: Redis): Promise<void> {
  await redis.expire(EXTRACTOR_HEARTBEAT_KEY, EXTRACTOR_HEARTBEAT_TTL_SECONDS);
}

export const extractorStatusSchema = z.object({
  /** MAP_EXTRACTOR_TOKEN défini côté API. */
  configured: z.boolean(),
  /** Service joignable (signal de vie récent). */
  online: z.boolean(),
  version: z.string().nullable(),
  lastSeenAt: z.string().nullable(),
});
export type ExtractorStatus = z.infer<typeof extractorStatusSchema>;

export async function extractorStatus(redis: Redis, configured: boolean): Promise<ExtractorStatus> {
  if (!configured) return { configured, online: false, version: null, lastSeenAt: null };
  const raw = await redis.get(EXTRACTOR_HEARTBEAT_KEY);
  let parsed: z.infer<typeof heartbeatSchema> | null = null;
  try {
    const result = heartbeatSchema.safeParse(raw ? JSON.parse(raw) : null);
    parsed = result.success ? result.data : null;
  } catch {
    parsed = null;
  }
  return {
    configured,
    online: parsed !== null,
    version: parsed?.version ?? null,
    lastSeenAt: parsed?.at ?? null,
  };
}

/** Extractions en cours sans nouvelle depuis STALE_JOB_MS : déclarées interrompues. */
export async function failStaleJobs(db: Database): Promise<void> {
  const limit = new Date(Date.now() - STALE_JOB_MS);
  await db.mapExtractionJob.updateMany({
    where: { status: 'RUNNING', heartbeatAt: { lt: limit } },
    data: { status: 'FAILED', error: EXTRACTION_ERROR_CODES.interrupted, finishedAt: new Date() },
  });
}

export const resultSchema = z.object({
  slug: z.string(),
  name: z.string(),
  outcome: z.enum(MAP_EXTRACTION_OUTCOMES),
});
const skippedSchema = z.object({
  name: z.string(),
  reason: z.enum(MAP_EXTRACTION_SKIP_REASONS),
});
export type ExtractionResult = z.infer<typeof resultSchema>;

export function parseList<T>(value: Prisma.JsonValue, schema: z.ZodType<T>): T[] {
  const parsed = z.array(schema).safeParse(value);
  return parsed.success ? parsed.data : [];
}

export const mapExtractionJobSchema = z.object({
  id: z.string(),
  kind: z.enum(EXTRACTION_KINDS),
  status: z.enum(['QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED']),
  activateNew: z.boolean(),
  cancelRequested: z.boolean(),
  step: z.enum(MAP_EXTRACTION_STEPS).nullable(),
  done: z.number().int(),
  total: z.number().int(),
  gameBuild: z.string().nullable(),
  manifestId: z.string().nullable(),
  downloadedBytes: z.number().int(),
  results: z.array(resultSchema),
  skipped: z.array(skippedSchema),
  error: z.string().nullable(),
  requestedBy: z.object({ id: z.string(), name: z.string() }).nullable(),
  createdAt: z.iso.datetime(),
  startedAt: z.iso.datetime().nullable(),
  finishedAt: z.iso.datetime().nullable(),
});
export type MapExtractionJobView = z.infer<typeof mapExtractionJobSchema>;

export const jobInclude = { requestedBy: true } as const;
type JobWithRequester = MapExtractionJob & { requestedBy: User | null };

export function toJobView(job: JobWithRequester): MapExtractionJobView {
  const step = z.enum(MAP_EXTRACTION_STEPS).safeParse(job.step);
  return {
    id: job.id,
    kind: job.kind,
    status: job.status,
    activateNew: job.activateNew,
    cancelRequested: job.cancelRequested,
    step: step.success ? step.data : null,
    done: job.done,
    total: job.total,
    gameBuild: job.gameBuild,
    manifestId: job.manifestId,
    downloadedBytes: job.downloadedBytes,
    results: parseList(job.results, resultSchema),
    skipped: parseList(job.skipped, skippedSchema),
    error: job.error,
    requestedBy: job.requestedBy
      ? { id: job.requestedBy.id, name: displayNameOf(job.requestedBy) }
      : null,
    createdAt: job.createdAt.toISOString(),
    startedAt: job.startedAt?.toISOString() ?? null,
    finishedAt: job.finishedAt?.toISOString() ?? null,
  };
}

/** Repères officiels du fichier overview, convertis en callouts (libellés FR/EN). */
const MARKER_CALLOUTS: Record<MapMarkerKind, { id: string; fr: string; en: string }> = {
  'ct-spawn': { id: 'ct-spawn', fr: 'Spawn CT', en: 'CT spawn' },
  't-spawn': { id: 't-spawn', fr: 'Spawn T', en: 'T spawn' },
  'bomb-a': { id: 'site-a', fr: 'Site A', en: 'A site' },
  'bomb-b': { id: 'site-b', fr: 'Site B', en: 'B site' },
};

export function markerCallouts(markers: ExtractedMapInput['markers']): MapCallout[] {
  const seen = new Set<MapMarkerKind>();
  const callouts: MapCallout[] = [];
  for (const marker of markers) {
    if (seen.has(marker.kind)) continue;
    seen.add(marker.kind);
    const { id, fr, en } = MARKER_CALLOUTS[marker.kind];
    callouts.push({ id, label: { fr, en }, x: marker.x, y: marker.y });
  }
  return callouts;
}

function today(): Date {
  return new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
}

/**
 * Crée ou met à jour une carte à partir d'un radar extrait du jeu.
 * - Nouvelle carte : inactive (sauf option de l'extraction), repères officiels en callouts.
 * - Carte existante : radar, provenance et calibration mis à jour ; nom, disponibilité
 *   et callouts saisis par l'administration conservés (les repères officiels ne sont
 *   ajoutés que si la carte n'a encore aucun callout).
 */
export async function importExtractedMap(
  db: Database,
  store: AssetStore,
  job: Pick<MapExtractionJob, 'id' | 'activateNew'>,
  slug: string,
  input: ExtractedMapInput,
  content: Buffer,
  image: ImageInfo,
  lower: { content: Buffer; image: ImageInfo; sourcePath: string } | null = null,
): Promise<MapExtractionOutcome> {
  const key = await store.put(content, image.extension);
  const lowerKey = lower ? await store.put(lower.content, lower.image.extension) : null;
  // Étage inférieur : remplacé s'il est fourni, conservé sinon.
  const lowerLevel = lower
    ? {
        lowerKey,
        lowerMime: lower.image.mime,
        lowerWidth: lower.image.width,
        lowerHeight: lower.image.height,
        lowerBytes: lower.content.length,
        lowerSourcePath: lower.sourcePath,
      }
    : {};
  const background = {
    backgroundKey: key,
    backgroundMime: image.mime,
    backgroundWidth: image.width,
    backgroundHeight: image.height,
    backgroundBytes: content.length,
  };
  const provenance = {
    sourcePath: input.sourcePath,
    gameBuild: input.gameBuild,
    extractedAt: today(),
  };
  const calibration = input.overview
    ? {
        overviewPosX: input.overview.posX,
        overviewPosY: input.overview.posY,
        overviewScale: input.overview.scale,
      }
    : {};
  const markers = markerCallouts(input.markers);

  const existing = await db.gameMap.findUnique({ where: { slug } });
  let outcome: MapExtractionOutcome;
  if (!existing) {
    await db.gameMap.create({
      data: {
        slug,
        name: input.name,
        active: job.activateNew,
        ...background,
        ...lowerLevel,
        ...provenance,
        ...calibration,
        callouts: markers,
      },
    });
    outcome = 'created';
  } else {
    const imageChanged = existing.backgroundKey !== key;
    const lowerChanged = lowerKey !== null && existing.lowerKey !== lowerKey;
    const calibrationChanged =
      input.overview !== null &&
      (existing.overviewPosX !== input.overview.posX ||
        existing.overviewPosY !== input.overview.posY ||
        existing.overviewScale !== input.overview.scale);
    const seedCallouts = parseCallouts(existing.callouts).length === 0 && markers.length > 0;
    await db.gameMap.update({
      where: { id: existing.id },
      data: {
        ...(imageChanged ? background : {}),
        ...(lowerChanged ? lowerLevel : {}),
        ...provenance,
        ...calibration,
        ...(seedCallouts ? { callouts: markers } : {}),
        // Radar, étage ou calibration modifiés par une mise à jour du jeu :
        // nouvelle version de la carte (lineups à revérifier, ADR 0017).
        ...(imageChanged || lowerChanged || calibrationChanged
          ? { layoutVersion: { increment: 1 }, layoutChangedAt: new Date() }
          : {}),
      },
    });
    if (imageChanged) await releaseBackground(db, store, existing.backgroundKey);
    if (lowerChanged) await releaseBackground(db, store, existing.lowerKey);
    outcome =
      imageChanged || lowerChanged || calibrationChanged || seedCallouts ? 'updated' : 'unchanged';
  }

  await db.$transaction(async (tx) => {
    const current = await tx.mapExtractionJob.findUniqueOrThrow({ where: { id: job.id } });
    const results = parseList(current.results, resultSchema).filter((row) => row.slug !== slug);
    // Nom réel de la carte (un nom modifié par l'administration est conservé).
    results.push({ slug, name: existing?.name ?? input.name, outcome });
    await tx.mapExtractionJob.update({
      where: { id: job.id },
      data: { results, heartbeatAt: new Date() },
    });
  });
  return outcome;
}
