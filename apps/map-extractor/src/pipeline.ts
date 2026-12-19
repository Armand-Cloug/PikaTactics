import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import type {
  ExtractionKind,
  ExtractorProgress,
  MapExtractionSkipReason,
  MapExtractionStep,
} from '@pika-tactics/validation';
import type { Logger } from 'pino';
import { ExtractorApiError, type ExtractorApi } from './api-client';
import {
  COMPETITIVE_CFG_FILE,
  FRENCH_LOCALIZATION_FILE,
  ITEMS_GAME_FILE,
  LOCALIZATION_FILE,
  VPK_ARCHIVE_PREFIX,
  VPK_DIRECTORY_FILE,
  WEAPONS_VDATA_FILE,
} from './constants';
import type { DataDecompiler, TextureDecoder } from './decoder';
import { buildEconomyRules } from './economy';
import { decodeGameText, parseMapNames, parseOverview, type OverviewData } from './keyvalues';
import { displayNames, isRelevantPath, planExtraction } from './selection';
import type { DepotManifest, DepotSource } from './steam/depot';
import {
  VPK_DIRECTORY_ARCHIVE,
  archiveFileName,
  parseVpkDirectory,
  type VpkDirectory,
} from './vpk';

/** Annulation demandée par un administrateur. */
export class ExtractionCancelled extends Error {
  override readonly name = 'ExtractionCancelled';
}

/** Arrêt du service pendant une extraction (redémarrage, déploiement). */
export class ExtractionStopped extends Error {
  override readonly name = 'ExtractionStopped';
}

/** Code d'erreur affiché (traduit) dans l'administration. */
export const STOPPED_ERROR = 'STOPPED';

export interface PipelineDeps {
  depot: DepotSource;
  decoder: TextureDecoder & DataDecompiler;
  api: ExtractorApi;
  logger: Logger;
  workDir: string;
  /** Arrêt du service. */
  signal?: AbortSignal;
  /** Appelé à chaque signal de vie (contrôle de santé du conteneur). */
  onTick?: () => void;
  keepAliveMs?: number;
}

export type ExtractionStatus = 'SUCCEEDED' | 'FAILED' | 'CANCELLED';

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : 'Erreur inconnue';
  return message.replace(/\s+/g, ' ').trim().slice(0, 500) || 'Erreur inconnue';
}

async function readEntry(
  path: string,
  index: VpkDirectory,
  directory: Buffer,
  manifest: DepotManifest,
  depot: DepotSource,
): Promise<Buffer> {
  const entry = index.entries.get(path);
  if (!entry) throw new Error(`Fichier absent de l’index : ${path}`);
  let body: Buffer;
  if (entry.length === 0) {
    body = Buffer.alloc(0);
  } else if (entry.archiveIndex === VPK_DIRECTORY_ARCHIVE) {
    const start = index.dataOffset + entry.offset;
    if (start + entry.length > directory.length) throw new Error(`Index tronqué : ${path}`);
    body = directory.subarray(start, start + entry.length);
  } else {
    const archive = manifest.files.get(archiveFileName(VPK_ARCHIVE_PREFIX, entry.archiveIndex));
    if (!archive) throw new Error(`Archive absente du dépôt : ${path}`);
    body = await depot.readRange(archive, entry.offset, entry.length);
  }
  const data = Buffer.concat([entry.preload, body]);
  if (crc32(data) >>> 0 !== entry.crc32) throw new Error(`Somme de contrôle invalide : ${path}`);
  return data;
}

function readOverview(data: Buffer | undefined, logger: Logger, slug: string): OverviewData | null {
  if (!data) return null;
  try {
    return parseOverview(decodeGameText(data));
  } catch (error) {
    logger.warn({ slug, err: errorMessage(error) }, 'fichier overview illisible');
    return null;
  }
}

type Report = (
  update: Omit<ExtractorProgress, 'step'> & { step?: MapExtractionStep },
) => Promise<void>;
type Skipped = { name: string; reason: MapExtractionSkipReason }[];

interface StageContext {
  job: { id: string; activateNew?: boolean };
  deps: PipelineDeps;
  manifest: DepotManifest;
  directory: Buffer;
  workDir: string;
  report: Report;
}

/** Conflit (409) : l'extraction a été annulée ou clôturée côté API. */
function rethrowConflict(error: unknown): never {
  if (error instanceof ExtractorApiError && error.status === 409) throw new ExtractionCancelled();
  throw error;
}

/** Radars et repères des cartes (ADR 0012). */
async function importMaps(context: StageContext): Promise<Skipped> {
  const { job, deps, manifest, directory, workDir, report } = context;
  const { api, depot, logger } = deps;
  const index = parseVpkDirectory(directory, isRelevantPath);
  const plan = planExtraction(index.entries.keys());
  if (plan.radars.length === 0) throw new Error('Aucun radar trouvé dans les fichiers du jeu');

  const wanted = [
    ...plan.radars.flatMap((radar) => [radar.radarPath, radar.overviewPath, radar.lowerPath]),
    index.entries.has(LOCALIZATION_FILE) ? LOCALIZATION_FILE : null,
  ].filter((path): path is string => path !== null);
  await report({ step: 'download', done: 0, total: wanted.length });
  const files = new Map<string, Buffer>();
  for (const [position, path] of wanted.entries()) {
    files.set(path, await readEntry(path, index, directory, manifest, depot));
    await report({ done: position + 1 });
  }

  await report({ step: 'decode', done: 0, total: plan.radars.length });
  const textures = new Map<string, Buffer>();
  const lowerName = (slug: string) => `${slug}_lower`;
  for (const radar of plan.radars) {
    const texture = files.get(radar.radarPath);
    if (texture) textures.set(radar.slug, texture);
    const lower = radar.lowerPath ? files.get(radar.lowerPath) : undefined;
    if (lower) textures.set(lowerName(radar.slug), lower);
  }
  const images = await deps.decoder.decode(textures, workDir);
  const localization = files.get(LOCALIZATION_FILE);
  const names = displayNames(
    plan.radars.map((radar) => radar.slug),
    parseMapNames(localization ? decodeGameText(localization) : ''),
  );

  const skipped: Skipped = [...plan.skipped];
  await report({ step: 'import', done: 0, total: plan.radars.length });
  for (const [position, radar] of plan.radars.entries()) {
    const image = images.get(radar.slug);
    if (!image) {
      skipped.push({ name: radar.slug, reason: 'DECODE_FAILED' });
    } else {
      const overview = readOverview(
        radar.overviewPath ? files.get(radar.overviewPath) : undefined,
        logger,
        radar.slug,
      );
      const lowerImage = images.get(lowerName(radar.slug));
      if (radar.lowerPath && !lowerImage) {
        skipped.push({ name: lowerName(radar.slug), reason: 'DECODE_FAILED' });
      }
      try {
        const outcome = await api.uploadMap(job.id, radar.slug, {
          name: names.get(radar.slug) ?? radar.slug,
          sourcePath: `${VPK_DIRECTORY_FILE}:${radar.radarPath}`,
          gameBuild: manifest.buildId,
          overview: overview
            ? { posX: overview.posX, posY: overview.posY, scale: overview.scale }
            : null,
          markers: overview?.markers ?? [],
          image: { mime: 'image/png', data: image.toString('base64') },
          lower:
            radar.lowerPath && lowerImage
              ? {
                  sourcePath: `${VPK_DIRECTORY_FILE}:${radar.lowerPath}`,
                  image: { mime: 'image/png', data: lowerImage.toString('base64') },
                }
              : null,
        });
        logger.info({ slug: radar.slug, outcome }, 'radar importé');
      } catch (error) {
        if (error instanceof ExtractorApiError && (error.status === 400 || error.status === 413)) {
          logger.warn({ slug: radar.slug, err: error.message }, 'radar refusé par l’API');
          skipped.push({ name: radar.slug, reason: 'REJECTED' });
        } else {
          rethrowConflict(error);
        }
      }
    }
    await report({ done: position + 1 });
  }
  return skipped;
}

const ECONOMY_VPK_FILES = new Set([
  WEAPONS_VDATA_FILE,
  ITEMS_GAME_FILE,
  LOCALIZATION_FILE,
  FRENCH_LOCALIZATION_FILE,
]);

/**
 * Référentiel économique (ADR 0018) : prix et primes (weapons.vdata),
 * camps et emplacements (items_game.txt), règles du mode compétitif
 * (gamemode_competitive.cfg, hors archives) et noms (fichiers de langue).
 * Le référentiel est enregistré en brouillon : un administrateur le valide.
 */
async function importEconomy(context: StageContext): Promise<Skipped> {
  const { job, deps, manifest, directory, workDir, report } = context;
  const { api, depot, logger } = deps;
  const index = parseVpkDirectory(directory, (path) => ECONOMY_VPK_FILES.has(path));
  for (const required of [WEAPONS_VDATA_FILE, ITEMS_GAME_FILE, LOCALIZATION_FILE]) {
    if (!index.entries.has(required)) throw new Error(`Fichier absent du jeu : ${required}`);
  }
  const cfgFile = manifest.files.get(COMPETITIVE_CFG_FILE);
  if (!cfgFile) throw new Error(`Fichier absent du jeu : ${COMPETITIVE_CFG_FILE}`);

  const wanted = [...ECONOMY_VPK_FILES].filter((path) => index.entries.has(path));
  await report({ step: 'download', done: 0, total: wanted.length + 1 });
  const files = new Map<string, Buffer>();
  const sources: { path: string; bytes: number; crc32: number }[] = [];
  for (const [position, path] of wanted.entries()) {
    const data = await readEntry(path, index, directory, manifest, depot);
    files.set(path, data);
    sources.push({
      path: `${VPK_DIRECTORY_FILE}:${path}`,
      bytes: data.length,
      crc32: crc32(data) >>> 0,
    });
    await report({ done: position + 1 });
  }
  // Fichier hors archives : intégrité des blocs vérifiée (SHA-1) par le dépôt.
  const cfg = await depot.readRange(cfgFile, 0, cfgFile.size);
  sources.push({ path: COMPETITIVE_CFG_FILE, bytes: cfg.length, crc32: crc32(cfg) >>> 0 });
  await report({ done: wanted.length + 1 });

  await report({ step: 'decode', done: 0, total: 1 });
  const vdata = files.get(WEAPONS_VDATA_FILE);
  const texts = vdata
    ? await deps.decoder.decompileData(new Map([['weapons', vdata]]), workDir)
    : new Map<string, string>();
  const weapons = texts.get('weapons');
  if (!weapons) throw new Error('Décompilation de weapons.vdata impossible');
  await report({ done: 1 });

  await report({ step: 'import', done: 0, total: 1 });
  const text = (path: string) => {
    const data = files.get(path);
    return data ? decodeGameText(data) : null;
  };
  const extraction = buildEconomyRules({
    weapons,
    itemsGame: text(ITEMS_GAME_FILE) ?? '',
    competitive: decodeGameText(cfg),
    english: text(LOCALIZATION_FILE) ?? '',
    french: text(FRENCH_LOCALIZATION_FILE),
  });
  try {
    const result = await api.uploadEconomy(job.id, {
      gameBuild: manifest.buildId,
      manifestId: manifest.manifestId,
      rules: extraction.rules,
      sources,
      skipped: extraction.skipped,
    });
    logger.info(
      { items: extraction.rules.items.length, ...result },
      'référentiel économique importé',
    );
  } catch (error) {
    rethrowConflict(error);
  }
  await report({ done: 1 });
  return [];
}

/**
 * Une extraction complète : connexion anonyme → manifeste public → index
 * VPK → téléchargement des seuls fichiers utiles (CRC32 vérifié) → décodage
 * → envoi à l'API (radars ou référentiel économique). Chaque étape est
 * signalée à l'API, qui répond si l'administrateur a demandé l'annulation.
 */
export async function runExtraction(
  job: { id: string; activateNew?: boolean; kind?: ExtractionKind },
  deps: PipelineDeps,
): Promise<ExtractionStatus> {
  const { api, depot, logger } = deps;
  let step: MapExtractionStep = 'connect';
  const workDir = await mkdtemp(join(deps.workDir, 'map-extraction-'));

  const report: Report = async (update) => {
    if (update.step) step = update.step;
    deps.onTick?.();
    const { cancelRequested } = await api.progress(job.id, {
      ...update,
      step,
      downloadedBytes: depot.downloadedBytes,
    });
    if (cancelRequested) throw new ExtractionCancelled();
    if (deps.signal?.aborted) throw new ExtractionStopped();
  };
  const keepAlive = setInterval(() => {
    deps.onTick?.();
    api.progress(job.id, { step, downloadedBytes: depot.downloadedBytes }).catch(() => undefined);
  }, deps.keepAliveMs ?? 15_000);

  try {
    await report({ step: 'connect' });
    await depot.connect();

    await report({ step: 'manifest' });
    const manifest = await depot.publicManifest();
    logger.info({ build: manifest.buildId, manifest: manifest.manifestId }, 'manifeste public');
    await report({ gameBuild: manifest.buildId, manifestId: manifest.manifestId });

    await report({ step: 'index' });
    const directoryFile = manifest.files.get(VPK_DIRECTORY_FILE);
    if (!directoryFile) throw new Error('Index des archives absent du dépôt');
    const directory = await depot.readRange(directoryFile, 0, directoryFile.size);
    const context: StageContext = { job, deps, manifest, directory, workDir, report };
    const skipped =
      job.kind === 'ECONOMY' ? await importEconomy(context) : await importMaps(context);

    clearInterval(keepAlive);
    await api.finish(job.id, { status: 'SUCCEEDED', skipped });
    return 'SUCCEEDED';
  } catch (error) {
    clearInterval(keepAlive);
    const cancelled = error instanceof ExtractionCancelled;
    const status: ExtractionStatus = cancelled ? 'CANCELLED' : 'FAILED';
    const message =
      error instanceof ExtractionStopped
        ? STOPPED_ERROR
        : cancelled
          ? undefined
          : errorMessage(error);
    if (!cancelled) logger.error({ err: message }, 'extraction en échec');
    try {
      await api.finish(job.id, { status, ...(message ? { error: message } : {}) });
    } catch (finishError) {
      // 409 : l'extraction a déjà été clôturée (interrompue, annulée).
      if (!(finishError instanceof ExtractorApiError && finishError.status === 409)) {
        logger.warn({ err: errorMessage(finishError) }, 'clôture de l’extraction impossible');
      }
    }
    return status;
  } finally {
    clearInterval(keepAlive);
    await depot.close().catch(() => undefined);
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
