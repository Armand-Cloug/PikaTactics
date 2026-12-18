import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, type ReadStream } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Stockage de fichiers adressés par contenu : clé = sha256.extension. Un même
 * fichier n'est écrit qu'une fois ; l'écriture passe par un fichier temporaire
 * renommé (atomique sur un même volume). Les clés sont validées avant tout
 * accès disque : aucun chemin fourni par un client n'est utilisé.
 */
const KEY_PATTERN = /^[a-f0-9]{64}\.(png|webp|jpg)$/;

export class AssetStore {
  private readonly root: string;

  constructor(directory: string) {
    this.root = path.resolve(directory);
  }

  static isValidKey(key: string): boolean {
    return KEY_PATTERN.test(key);
  }

  private pathFor(key: string): string {
    if (!AssetStore.isValidKey(key)) throw new Error('Clé de fichier invalide');
    return path.join(this.root, key.slice(0, 2), key);
  }

  async put(content: Buffer, extension: string): Promise<string> {
    const key = `${createHash('sha256').update(content).digest('hex')}.${extension}`;
    const target = this.pathFor(key);
    if (await this.exists(key)) return key;
    await mkdir(path.dirname(target), { recursive: true, mode: 0o750 });
    const temporary = `${target}.${randomBytes(6).toString('hex')}.tmp`;
    try {
      await writeFile(temporary, content, { mode: 0o640, flag: 'wx' });
      await rename(temporary, target);
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
    return key;
  }

  /**
   * Fichier propre à son propriétaire (captures des lineups) : clé aléatoire,
   * jamais partagée, supprimable sans comptage de références.
   */
  async putUnique(content: Buffer, extension: string): Promise<string> {
    const key = `${randomBytes(32).toString('hex')}.${extension}`;
    const target = this.pathFor(key);
    await mkdir(path.dirname(target), { recursive: true, mode: 0o750 });
    await writeFile(target, content, { mode: 0o640, flag: 'wx' });
    return key;
  }

  /** Clés présentes sur le disque (nettoyage des fichiers orphelins). */
  async *keys(): AsyncGenerator<{ key: string; modifiedAt: Date }> {
    let folders: string[];
    try {
      folders = await readdir(this.root);
    } catch {
      return;
    }
    for (const folder of folders) {
      if (!/^[a-f0-9]{2}$/.test(folder)) continue;
      for (const name of await readdir(path.join(this.root, folder))) {
        if (!AssetStore.isValidKey(name) || !name.startsWith(folder)) continue;
        const info = await stat(path.join(this.root, folder, name));
        yield { key: name, modifiedAt: info.mtime };
      }
    }
  }

  async exists(key: string): Promise<boolean> {
    try {
      return (await stat(this.pathFor(key))).isFile();
    } catch {
      return false;
    }
  }

  async readAll(key: string): Promise<Buffer> {
    return readFile(this.pathFor(key));
  }

  read(key: string): ReadStream {
    return createReadStream(this.pathFor(key));
  }

  async remove(key: string): Promise<void> {
    await rm(this.pathFor(key), { force: true });
  }
}
