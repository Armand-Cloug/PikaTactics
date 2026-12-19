import { execFile } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const NAME_PATTERN = /^[a-z0-9_]{1,80}$/;

/** Conversion des textures du jeu (.vtex_c) en PNG. */
export interface TextureDecoder {
  /** Clé : nom technique de la carte ; valeur : texture compilée → PNG. */
  decode(textures: Map<string, Buffer>, workDir: string): Promise<Map<string, Buffer>>;
}

/** Décompilation des données compilées du jeu (.vdata_c) en KeyValues3 texte. */
export interface DataDecompiler {
  /** Clé : nom technique ; valeur : fichier .vdata_c → texte KV3. */
  decompileData(files: Map<string, Buffer>, workDir: string): Promise<Map<string, string>>;
}

/**
 * Source2Viewer-CLI (ValveResourceFormat, MIT), exécuté sans shell avec des
 * arguments fixes, un environnement minimal et une limite de durée. Les noms
 * de fichiers sont contrôlés (aucune donnée externe dans la ligne de commande).
 */
export class Source2ViewerDecoder implements TextureDecoder, DataDecompiler {
  constructor(
    private readonly cliPath: string,
    private readonly timeoutMs = 120_000,
  ) {}

  private async run(
    files: Map<string, Buffer>,
    workDir: string,
    extension: string,
    folder: string,
  ): Promise<{ output: string; produced: Set<string> }> {
    const input = join(workDir, `${folder}-in`);
    const output = join(workDir, `${folder}-out`);
    await mkdir(input, { recursive: true });
    await mkdir(output, { recursive: true });
    for (const [name, data] of files) {
      if (!NAME_PATTERN.test(name)) throw new Error('Nom de fichier invalide');
      await writeFile(join(input, `${name}.${extension}`), data);
    }
    await execFileAsync(this.cliPath, ['-i', input, '-o', output, '-d', '-q', '--threads', '2'], {
      timeout: this.timeoutMs,
      maxBuffer: 4 * 1024 * 1024,
      env: {
        PATH: process.env.PATH ?? '/usr/bin:/bin',
        HOME: workDir,
        TMPDIR: workDir,
        DOTNET_SYSTEM_GLOBALIZATION_INVARIANT: '1',
        DOTNET_CLI_TELEMETRY_OPTOUT: '1',
        DOTNET_BUNDLE_EXTRACT_BASE_DIR: workDir,
      },
    });
    return { output, produced: new Set(await readdir(output)) };
  }

  async decompileData(files: Map<string, Buffer>, workDir: string): Promise<Map<string, string>> {
    const { output, produced } = await this.run(files, workDir, 'vdata_c', 'vdata');
    const texts = new Map<string, string>();
    for (const name of files.keys()) {
      const file = `${name}.vdata`;
      if (produced.has(file)) texts.set(name, await readFile(join(output, file), 'utf8'));
    }
    return texts;
  }

  async decode(textures: Map<string, Buffer>, workDir: string): Promise<Map<string, Buffer>> {
    const { output, produced } = await this.run(textures, workDir, 'vtex_c', 'textures');
    const images = new Map<string, Buffer>();
    for (const name of textures.keys()) {
      const file = `${name}.png`;
      if (produced.has(file)) images.set(name, await readFile(join(output, file)));
    }
    return images;
  }
}
