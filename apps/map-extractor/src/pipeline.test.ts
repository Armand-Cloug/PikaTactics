import { tmpdir } from 'node:os';
import type {
  ExtractedEconomyInput,
  ExtractedMapInput,
  ExtractorProgress,
  MapExtractionOutcome,
} from '@pika-tactics/validation';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { ExtractorApiError, type ExtractorApi, type FinishInput } from './api-client';
import type { DataDecompiler, TextureDecoder } from './decoder';
import { STOPPED_ERROR, runExtraction } from './pipeline';
import type { DepotFile, DepotManifest, DepotSource } from './steam/depot';
import {
  COMPETITIVE_CFG,
  ENGLISH,
  FRENCH,
  ITEMS_GAME,
  WEAPONS_KV3,
} from './test-support/economy-sources';
import { buildVpk, type TestVpkFile } from './test-support/vpk-builder';
import { VPK_DIRECTORY_ARCHIVE, assembleRange, chunksForRange, type DepotChunk } from './vpk';

const logger = pino({ level: 'silent' });
const RADAR = (name: string) => `panorama/images/overheadmaps/${name}_radar_psd.vtex_c`;
const CHUNK = 16;

function depotFile(path: string, data: Buffer): DepotFile {
  const chunks: DepotChunk[] = [];
  for (let offset = 0; offset < data.length; offset += CHUNK) {
    const size = Math.min(CHUNK, data.length - offset);
    chunks.push({ sha: `${path}:${offset}`, offset, size, compressedSize: Math.ceil(size / 2) });
  }
  return { path, size: data.length, chunks };
}

/** Faux dépôt : vraies archives VPK en mémoire, découpées en blocs comme sur Steam. */
class FakeDepot implements DepotSource {
  downloadedBytes = 0;
  closed = false;
  private readonly data = new Map<string, Buffer>();
  constructor(
    private readonly files: TestVpkFile[],
    /** Fichiers du dépôt hors archives VPK (chemin → contenu). */
    private readonly loose: Record<string, Buffer> = {},
  ) {}
  async connect() {}
  async publicManifest(): Promise<DepotManifest> {
    const { directory, archives } = buildVpk(this.files);
    const files = new Map<string, DepotFile>();
    this.data.set('game/csgo/pak01_dir.vpk', directory);
    files.set('game/csgo/pak01_dir.vpk', depotFile('game/csgo/pak01_dir.vpk', directory));
    for (const [index, buffer] of archives) {
      const path = `game/csgo/pak01_${String(index).padStart(3, '0')}.vpk`;
      this.data.set(path, buffer);
      files.set(path, depotFile(path, buffer));
    }
    for (const [path, buffer] of Object.entries(this.loose)) {
      this.data.set(path, buffer);
      files.set(path, depotFile(path, buffer));
    }
    return { buildId: '123456', manifestId: '987654321', files };
  }
  async readRange(file: DepotFile, offset: number, length: number) {
    const source = this.data.get(file.path) ?? Buffer.alloc(0);
    const parts = chunksForRange(file.chunks, offset, length).map((chunk) => {
      this.downloadedBytes += chunk.compressedSize;
      return { chunk, data: source.subarray(chunk.offset, chunk.offset + chunk.size) };
    });
    return assembleRange(parts, offset, length);
  }
  async close() {
    this.closed = true;
  }
}

class FakeApi implements ExtractorApi {
  progressCalls: ExtractorProgress[] = [];
  uploads: { slug: string; body: ExtractedMapInput }[] = [];
  economy: ExtractedEconomyInput[] = [];
  finished: FinishInput | null = null;
  constructor(
    private readonly options: {
      cancelAfterProgress?: number;
      reject?: string;
    } = {},
  ) {}
  async claim() {
    return null;
  }
  async progress(_jobId: string, body: ExtractorProgress) {
    this.progressCalls.push(body);
    return {
      cancelRequested:
        this.options.cancelAfterProgress !== undefined &&
        this.progressCalls.length >= this.options.cancelAfterProgress,
    };
  }
  async uploadMap(
    _jobId: string,
    slug: string,
    body: ExtractedMapInput,
  ): Promise<MapExtractionOutcome> {
    if (slug === this.options.reject)
      throw new ExtractorApiError(400, 'VALIDATION_FAILED', 'refusé');
    this.uploads.push({ slug, body });
    return 'created';
  }
  async uploadEconomy(_jobId: string, body: ExtractedEconomyInput) {
    if (this.options.reject === 'economy') {
      throw new ExtractorApiError(409, 'CONFLICT', 'Extraction terminée');
    }
    this.economy.push(body);
    return { outcome: 'created' as const, version: 1 };
  }
  async finish(_jobId: string, body: FinishInput) {
    this.finished = body;
  }
}

const decoder = (missing: string[] = []): TextureDecoder & DataDecompiler => ({
  async decode(textures) {
    return new Map(
      [...textures]
        .filter(([name]) => !missing.includes(name))
        .map(([name, data]) => [name, Buffer.from(`png:${data.toString()}`)]),
    );
  },
  // Faux décompilateur : le « fichier compilé » contient déjà le texte KV3.
  async decompileData(files) {
    return new Map(
      [...files]
        .filter(([name]) => !missing.includes(name))
        .map(([name, data]) => [name, data.toString('utf8')]),
    );
  },
});

const OVERVIEW =
  '"de_alpha" { "pos_x" "-100" "pos_y" "200" "scale" "2" "bombA_x" "0.5" "bombA_y" "0.25" }';
const gameFiles = (): TestVpkFile[] => [
  { path: RADAR('de_alpha'), data: Buffer.from('texture-alpha-with-some-length') },
  { path: RADAR('de_alpha_lower'), data: Buffer.from('lower') },
  { path: RADAR('cs_bravo'), data: Buffer.from('texture-bravo'), archive: 1 },
  { path: RADAR('workshop_preview'), data: Buffer.from('ignored') },
  { path: 'resource/overviews/de_alpha.txt', data: Buffer.from(OVERVIEW), preload: 4 },
  {
    path: 'resource/csgo_english.txt',
    data: Buffer.from('"lang" { "Tokens" { "SFUI_Map_de_alpha" "Alpha" } }'),
    archive: VPK_DIRECTORY_ARCHIVE,
  },
  { path: 'materials/unrelated.vmat_c', data: Buffer.alloc(200, 7) },
];

describe('extraction complète', () => {
  it('importe chaque radar avec nom, provenance, calibration et repères', async () => {
    const depot = new FakeDepot(gameFiles());
    const api = new FakeApi();
    const status = await runExtraction(
      { id: 'job1' },
      { depot, decoder: decoder(), api, logger, workDir: tmpdir() },
    );
    expect(status).toBe('SUCCEEDED');
    expect(api.uploads.map((upload) => upload.slug)).toEqual(['cs_bravo', 'de_alpha']);
    const alpha = api.uploads.find((upload) => upload.slug === 'de_alpha')?.body;
    expect(alpha).toMatchObject({
      name: 'Alpha',
      gameBuild: '123456',
      sourcePath: `game/csgo/pak01_dir.vpk:${RADAR('de_alpha')}`,
      overview: { posX: -100, posY: 200, scale: 2 },
      markers: [{ kind: 'bomb-a', x: 512, y: 256 }],
    });
    expect(Buffer.from(alpha?.image.data ?? '', 'base64').toString()).toBe(
      'png:texture-alpha-with-some-length',
    );
    expect(alpha?.lower?.sourcePath).toBe(`game/csgo/pak01_dir.vpk:${RADAR('de_alpha_lower')}`);
    expect(Buffer.from(alpha?.lower?.image.data ?? '', 'base64').toString()).toBe('png:lower');
    const bravo = api.uploads.find((upload) => upload.slug === 'cs_bravo')?.body;
    expect(bravo).toMatchObject({ name: 'Bravo', overview: null, markers: [], lower: null });
    expect(api.finished).toEqual({ status: 'SUCCEEDED', skipped: [] });
    const steps = [...new Set(api.progressCalls.map((call) => call.step))];
    expect(steps).toEqual(['connect', 'manifest', 'index', 'download', 'decode', 'import']);
    expect(api.progressCalls.some((call) => call.gameBuild === '123456')).toBe(true);
    // Seuls les blocs utiles ont été lus (pas l'archive « materials » entière).
    expect(depot.downloadedBytes).toBeGreaterThan(0);
    expect(depot.closed).toBe(true);
  });

  it('somme de contrôle invalide : échec explicite, rien n’est importé', async () => {
    const files = gameFiles().map((file) =>
      file.path === RADAR('cs_bravo') ? { ...file, corruptCrc: true } : file,
    );
    const api = new FakeApi();
    const status = await runExtraction(
      { id: 'job2' },
      { depot: new FakeDepot(files), decoder: decoder(), api, logger, workDir: tmpdir() },
    );
    expect(status).toBe('FAILED');
    expect(api.uploads).toEqual([]);
    expect(api.finished?.status).toBe('FAILED');
    expect(api.finished?.error).toContain('Somme de contrôle invalide');
  });

  it('annulation demandée par l’administrateur : arrêt et clôture « annulée »', async () => {
    const api = new FakeApi({ cancelAfterProgress: 5 });
    const status = await runExtraction(
      { id: 'job3' },
      { depot: new FakeDepot(gameFiles()), decoder: decoder(), api, logger, workDir: tmpdir() },
    );
    expect(status).toBe('CANCELLED');
    expect(api.uploads).toEqual([]);
    expect(api.finished).toEqual({ status: 'CANCELLED' });
  });

  it('radar refusé par l’API ou non décodé : signalé, les autres continuent', async () => {
    const api = new FakeApi({ reject: 'cs_bravo' });
    const status = await runExtraction(
      { id: 'job4' },
      {
        depot: new FakeDepot([
          ...gameFiles(),
          { path: RADAR('de_charlie'), data: Buffer.from('texture-charlie') },
        ]),
        decoder: decoder(['de_charlie', 'de_alpha_lower']),
        api,
        logger,
        workDir: tmpdir(),
      },
    );
    expect(status).toBe('SUCCEEDED');
    expect(api.uploads.map((upload) => upload.slug)).toEqual(['de_alpha']);
    // Étage non décodé : la carte principale est importée sans lui.
    expect(api.uploads[0]?.body.lower).toBeNull();
    expect(api.finished?.skipped).toEqual([
      { name: 'cs_bravo', reason: 'REJECTED' },
      { name: 'de_alpha_lower', reason: 'DECODE_FAILED' },
      { name: 'de_charlie', reason: 'DECODE_FAILED' },
    ]);
  });

  it('arrêt du service pendant l’extraction : clôture en échec « STOPPED »', async () => {
    const controller = new AbortController();
    controller.abort();
    const api = new FakeApi();
    const status = await runExtraction(
      { id: 'job5' },
      {
        depot: new FakeDepot(gameFiles()),
        decoder: decoder(),
        api,
        logger,
        workDir: tmpdir(),
        signal: controller.signal,
      },
    );
    expect(status).toBe('FAILED');
    expect(api.finished).toEqual({ status: 'FAILED', error: STOPPED_ERROR });
  });
});

describe('extraction du référentiel économique', () => {
  const economyFiles = (): TestVpkFile[] => [
    { path: 'scripts/weapons.vdata_c', data: Buffer.from(WEAPONS_KV3) },
    { path: 'scripts/items/items_game.txt', data: Buffer.from(ITEMS_GAME), archive: 1 },
    { path: 'resource/csgo_english.txt', data: Buffer.from(ENGLISH) },
    {
      path: 'resource/csgo_french.txt',
      data: Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(FRENCH, 'utf16le')]),
    },
    { path: RADAR('de_alpha'), data: Buffer.from('ignored-for-economy') },
  ];
  const loose = { 'game/csgo/cfg/gamemode_competitive.cfg': Buffer.from(COMPETITIVE_CFG) };

  it('assemble le référentiel avec ses sources et l’envoie à l’API', async () => {
    const api = new FakeApi();
    const status = await runExtraction(
      { id: 'eco1', kind: 'ECONOMY' },
      {
        depot: new FakeDepot(economyFiles(), loose),
        decoder: decoder(),
        api,
        logger,
        workDir: tmpdir(),
      },
    );
    expect(status).toBe('SUCCEEDED');
    expect(api.uploads).toEqual([]);
    const [body] = api.economy;
    expect(body).toMatchObject({ gameBuild: '123456', manifestId: '987654321' });
    expect(body?.rules.items.find((item) => item.id === 'weapon_ak47')?.price).toBe(2700);
    // Fichier de langue UTF-16 décodé.
    expect(body?.rules.items.find((item) => item.id === 'weapon_flashbang')?.name.fr).toBe('GSS');
    expect(body?.sources.map((source) => source.path)).toEqual([
      'game/csgo/pak01_dir.vpk:scripts/weapons.vdata_c',
      'game/csgo/pak01_dir.vpk:scripts/items/items_game.txt',
      'game/csgo/pak01_dir.vpk:resource/csgo_english.txt',
      'game/csgo/pak01_dir.vpk:resource/csgo_french.txt',
      'game/csgo/cfg/gamemode_competitive.cfg',
    ]);
    expect(body?.sources.every((source) => source.bytes > 0 && source.crc32 >= 0)).toBe(true);
    expect(body?.skipped).toContainEqual({
      id: 'item_cutters',
      reason: 'équipement non pris en charge',
    });
    expect(api.finished).toEqual({ status: 'SUCCEEDED', skipped: [] });
    const steps = [...new Set(api.progressCalls.map((call) => call.step))];
    expect(steps).toEqual(['connect', 'manifest', 'index', 'download', 'decode', 'import']);
  });

  it('fichier du mode absent : échec explicite', async () => {
    const api = new FakeApi();
    const status = await runExtraction(
      { id: 'eco2', kind: 'ECONOMY' },
      { depot: new FakeDepot(economyFiles()), decoder: decoder(), api, logger, workDir: tmpdir() },
    );
    expect(status).toBe('FAILED');
    expect(api.finished?.error).toContain('gamemode_competitive.cfg');
    expect(api.economy).toEqual([]);
  });

  it('décompilation impossible : échec explicite', async () => {
    const api = new FakeApi();
    const status = await runExtraction(
      { id: 'eco3', kind: 'ECONOMY' },
      {
        depot: new FakeDepot(economyFiles(), loose),
        decoder: decoder(['weapons']),
        api,
        logger,
        workDir: tmpdir(),
      },
    );
    expect(status).toBe('FAILED');
    expect(api.finished?.error).toContain('weapons.vdata');
  });

  it('extraction clôturée côté API pendant l’envoi : annulée', async () => {
    const api = new FakeApi({ reject: 'economy' });
    const status = await runExtraction(
      { id: 'eco4', kind: 'ECONOMY' },
      {
        depot: new FakeDepot(economyFiles(), loose),
        decoder: decoder(),
        api,
        logger,
        workDir: tmpdir(),
      },
    );
    expect(status).toBe('CANCELLED');
  });
});
