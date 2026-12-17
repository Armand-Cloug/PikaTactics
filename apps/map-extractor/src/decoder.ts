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

/**
 * Source2Viewer-CLI (ValveResourceFormat, MIT), exécuté sans shell avec des
 * arguments fixes, un environnement minimal et une limite de durée. Les noms
 * de fichiers sont contrôlés (aucune donnée externe dans la ligne de commande).
 */
export class Source2ViewerDecoder implements TextureDecoder {
  constructor(
    private readonly cliPath: string,
    private readonly timeoutMs = 120_000,
  ) {}

  async decode(textures: Map<string, Buffer>, workDir: string): Promise<Map<string, Buffer>> {
    const input = join(workDir, 'textures');
    const output = join(workDir, 'png');
    await mkdir(input, { recursive: true });
    await mkdir(output, { recursive: true });
    for (const [name, data] of textures) {
      if (!NAME_PATTERN.test(name)) throw new Error('Nom de texture invalide');
      await writeFile(join(input, `${name}.vtex_c`), data);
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
    const produced = new Set(await readdir(output));
    const images = new Map<string, Buffer>();
    for (const name of textures.keys()) {
      const file = `${name}.png`;
      if (produced.has(file)) images.set(name, await readFile(join(output, file)));
    }
    return images;
  }
}
