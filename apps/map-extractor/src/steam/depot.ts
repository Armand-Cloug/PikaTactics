import type { Logger } from 'pino';
import SteamUser, { type ContentServer, type ManifestFile } from 'steam-user';
import { z } from 'zod';
import {
  COMPETITIVE_CFG_FILE,
  CS2_APP_ID,
  CS2_BRANCH,
  CS2_DEPOT_ID,
  VPK_ARCHIVE_PREFIX,
  VPK_DIRECTORY_FILE,
} from '../constants';
import { assembleRange, chunksForRange, type DepotChunk } from '../vpk';

export interface DepotFile {
  path: string;
  size: number;
  chunks: DepotChunk[];
}

export interface DepotManifest {
  /** Build public du jeu (buildid Steam). */
  buildId: string;
  manifestId: string;
  files: Map<string, DepotFile>;
}

/** Source des fichiers du jeu (Steam en production, fausse source dans les tests). */
export interface DepotSource {
  connect(): Promise<void>;
  publicManifest(): Promise<DepotManifest>;
  readRange(file: DepotFile, offset: number, length: number): Promise<Buffer>;
  /** Octets réellement transférés (blocs compressés). */
  readonly downloadedBytes: number;
  close(): Promise<void>;
}

const LOGON_TIMEOUT_MS = 30_000;
const REQUEST_TIMEOUT_MS = 60_000;
const CHUNK_ATTEMPTS = 3;
const CHUNK_CONCURRENCY = 4;

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Délai dépassé : ${label}`)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

const numeric = z.string().regex(/^[0-9]{1,20}$/);
/** Branche publique (CS2_BRANCH) : build en cours et manifeste de chaque dépôt. */
const appInfoSchema = z.object({
  depots: z.looseObject({
    branches: z.looseObject({ public: z.object({ buildid: numeric }) }),
  }),
});
const depotInfoSchema = z.object({
  manifests: z.looseObject({ public: z.union([z.object({ gid: numeric }), numeric]) }),
});

const toNumber = (value: string | number) => {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw new Error('Manifeste Steam invalide');
  return parsed;
};

function toDepotFile(file: ManifestFile): DepotFile {
  return {
    path: file.filename.replace(/\\/g, '/'),
    size: toNumber(file.size),
    chunks: file.chunks.map((chunk) => ({
      sha: chunk.sha.toLowerCase(),
      offset: toNumber(chunk.offset),
      size: toNumber(chunk.cb_original),
      compressedSize: toNumber(chunk.cb_compressed),
    })),
  };
}

/**
 * Accès au dépôt CS2 via le CDN Steam en connexion ANONYME (aucun compte,
 * aucun identifiant). Seuls les blocs (≤ 1 Mio) contenant les fichiers
 * utiles sont téléchargés ; steam-user vérifie le SHA-1 de chaque bloc.
 */
export class SteamDepot implements DepotSource {
  private client: SteamUser | null = null;
  private servers: ContentServer[] = [];
  private serverIndex = 0;
  private readonly chunkCache = new Map<string, Promise<Buffer>>();
  private transferred = 0;

  constructor(private readonly logger: Logger) {}

  get downloadedBytes(): number {
    return this.transferred;
  }

  async connect(): Promise<void> {
    const client = new SteamUser({
      dataDirectory: null,
      autoRelogin: false,
      enablePicsCache: false,
      renewRefreshTokens: false,
    });
    this.client = client;
    await withTimeout(
      new Promise<void>((resolve, reject) => {
        client.once('loggedOn', () => resolve());
        client.once('error', (error: unknown) =>
          reject(error instanceof Error ? error : new Error('Connexion Steam refusée')),
        );
        client.logOn({ anonymous: true });
      }),
      LOGON_TIMEOUT_MS,
      'connexion anonyme à Steam',
    );
    // Erreurs ultérieures (déconnexion) : journalisées, jamais fatales au processus.
    client.on('error', (error: unknown) => {
      this.logger.warn({ err: error instanceof Error ? error.message : 'inconnue' }, 'Steam');
    });
  }

  private requireClient(): SteamUser {
    if (!this.client) throw new Error('Steam non connecté');
    return this.client;
  }

  async publicManifest(): Promise<DepotManifest> {
    const client = this.requireClient();
    const info = await withTimeout(
      client.getProductInfo([CS2_APP_ID], [], true),
      REQUEST_TIMEOUT_MS,
      'informations de l’application',
    );
    const parsed = appInfoSchema.safeParse(info.apps[String(CS2_APP_ID)]?.appinfo);
    if (!parsed.success) throw new Error('Informations Steam de CS2 inattendues');
    const depot = depotInfoSchema.safeParse(parsed.data.depots[String(CS2_DEPOT_ID)]);
    if (!depot.success) throw new Error('Dépôt CS2 introuvable');
    const published = depot.data.manifests.public;
    const manifestId = typeof published === 'string' ? published : published.gid;
    const buildId = parsed.data.depots.branches.public.buildid;

    const { manifest } = await withTimeout(
      client.getManifest(CS2_APP_ID, CS2_DEPOT_ID, manifestId, CS2_BRANCH),
      REQUEST_TIMEOUT_MS,
      'manifeste du dépôt',
    );
    const files = new Map<string, DepotFile>();
    for (const file of manifest.files) {
      const depotFile = toDepotFile(file);
      if (
        depotFile.path === VPK_DIRECTORY_FILE ||
        depotFile.path === COMPETITIVE_CFG_FILE ||
        depotFile.path.startsWith(VPK_ARCHIVE_PREFIX)
      ) {
        files.set(depotFile.path, depotFile);
      }
    }
    const { servers } = await withTimeout(
      client.getContentServers(CS2_APP_ID),
      REQUEST_TIMEOUT_MS,
      'serveurs de contenu',
    );
    if (servers.length === 0) throw new Error('Aucun serveur de contenu Steam');
    this.servers = servers;
    return { buildId, manifestId, files };
  }

  private downloadChunk(chunk: DepotChunk): Promise<Buffer> {
    const cached = this.chunkCache.get(chunk.sha);
    if (cached) return cached;
    const client = this.requireClient();
    const task = (async () => {
      let lastError: unknown;
      for (let attempt = 0; attempt < CHUNK_ATTEMPTS; attempt += 1) {
        const server = this.servers[this.serverIndex++ % this.servers.length];
        try {
          const { chunk: data } = await withTimeout(
            client.downloadChunk(CS2_APP_ID, CS2_DEPOT_ID, chunk.sha, server),
            REQUEST_TIMEOUT_MS,
            'bloc du dépôt',
          );
          if (data.length !== chunk.size) throw new Error('Taille de bloc inattendue');
          this.transferred += chunk.compressedSize;
          return data;
        } catch (error) {
          lastError = error;
        }
      }
      throw lastError instanceof Error ? lastError : new Error('Téléchargement impossible');
    })();
    this.chunkCache.set(chunk.sha, task);
    task.catch(() => this.chunkCache.delete(chunk.sha));
    return task;
  }

  async readRange(file: DepotFile, offset: number, length: number): Promise<Buffer> {
    if (length === 0) return Buffer.alloc(0);
    if (offset < 0 || offset + length > file.size) throw new Error('Plage hors du fichier');
    const chunks = chunksForRange(file.chunks, offset, length);
    const parts: { chunk: DepotChunk; data: Buffer }[] = [];
    for (let index = 0; index < chunks.length; index += CHUNK_CONCURRENCY) {
      const batch = chunks.slice(index, index + CHUNK_CONCURRENCY);
      const data = await Promise.all(batch.map((chunk) => this.downloadChunk(chunk)));
      batch.forEach((chunk, position) => {
        const buffer = data[position];
        if (buffer) parts.push({ chunk, data: buffer });
      });
    }
    return assembleRange(parts, offset, length);
  }

  async close(): Promise<void> {
    this.chunkCache.clear();
    if (!this.client) return;
    try {
      this.client.logOff();
    } catch {
      // Déjà déconnecté.
    }
    this.client.removeAllListeners();
    this.client = null;
  }
}
