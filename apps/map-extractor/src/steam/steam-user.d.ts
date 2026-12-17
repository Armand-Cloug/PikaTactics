/**
 * Sous-ensemble typé de steam-user 5.x (paquet sans définitions TypeScript),
 * limité aux appels utilisés : connexion anonyme et CDN de contenu.
 */
declare module 'steam-user' {
  import type { EventEmitter } from 'node:events';

  export interface SteamUserOptions {
    dataDirectory?: string | null;
    autoRelogin?: boolean;
    enablePicsCache?: boolean;
    renewRefreshTokens?: boolean;
  }

  export interface ContentServer {
    Host: string;
    vhost?: string;
    type?: string;
    https_support?: string;
  }

  export interface ManifestChunk {
    sha: string;
    offset: string | number;
    cb_original: string | number;
    cb_compressed: string | number;
  }

  export interface ManifestFile {
    filename: string;
    size: string | number;
    flags: number;
    chunks: ManifestChunk[];
  }

  export default class SteamUser extends EventEmitter {
    constructor(options?: SteamUserOptions);
    logOn(details: { anonymous: true }): void;
    logOff(): void;
    getProductInfo(
      apps: number[],
      packages: number[],
      inclTokens?: boolean,
    ): Promise<{ apps: Record<string, { appinfo: unknown }> }>;
    getManifest(
      appID: number,
      depotID: number,
      manifestID: string,
      branchName: string,
    ): Promise<{ manifest: { files: ManifestFile[] } }>;
    getContentServers(appID: number): Promise<{ servers: ContentServer[] }>;
    downloadChunk(
      appID: number,
      depotID: number,
      chunkSha1: string,
      contentServer?: ContentServer,
    ): Promise<{ chunk: Buffer }>;
  }
}
