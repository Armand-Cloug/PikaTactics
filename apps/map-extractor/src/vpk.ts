/**
 * Lecture de l'index d'une archive VPK (format Valve v1/v2) : arborescence
 * extension → dossier → fichier, avec pour chaque fichier l'archive de
 * données, la position, la taille et le CRC32 du contenu.
 * Format : https://developer.valvesoftware.com/wiki/VPK_(file_format)
 */
export const VPK_SIGNATURE = 0x55aa1234;
/** Données stockées dans le fichier d'index lui-même (après l'arborescence). */
export const VPK_DIRECTORY_ARCHIVE = 0x7fff;
const ENTRY_TERMINATOR = 0xffff;

export class VpkError extends Error {
  override readonly name = 'VpkError';
}

export interface VpkEntry {
  path: string;
  crc32: number;
  /** Octets stockés directement dans l'index (souvent vides). */
  preload: Buffer;
  archiveIndex: number;
  offset: number;
  length: number;
}

export interface VpkDirectory {
  version: 1 | 2;
  /** Position des données internes à l'index (archive 0x7fff). */
  dataOffset: number;
  entries: Map<string, VpkEntry>;
}

class Reader {
  position: number;
  constructor(
    private readonly buffer: Buffer,
    start: number,
    private readonly end: number,
  ) {
    this.position = start;
  }

  private ensure(size: number) {
    if (this.position + size > this.end) throw new VpkError('Index VPK tronqué');
  }

  string(): string {
    const stop = this.buffer.indexOf(0, this.position);
    if (stop === -1 || stop >= this.end) throw new VpkError('Index VPK tronqué');
    const value = this.buffer.toString('utf8', this.position, stop);
    this.position = stop + 1;
    return value;
  }

  u16(): number {
    this.ensure(2);
    const value = this.buffer.readUInt16LE(this.position);
    this.position += 2;
    return value;
  }

  u32(): number {
    this.ensure(4);
    const value = this.buffer.readUInt32LE(this.position);
    this.position += 4;
    return value;
  }

  bytes(size: number): Buffer {
    this.ensure(size);
    const value = Buffer.from(this.buffer.subarray(this.position, this.position + size));
    this.position += size;
    return value;
  }

  skip(size: number) {
    this.ensure(size);
    this.position += size;
  }
}

/**
 * Analyse l'index. `keep` filtre les chemins conservés (l'index de CS2
 * contient environ 145 000 fichiers ; seuls quelques dizaines sont utiles).
 */
export function parseVpkDirectory(
  buffer: Buffer,
  keep: (path: string) => boolean = () => true,
): VpkDirectory {
  if (buffer.length < 12 || buffer.readUInt32LE(0) !== VPK_SIGNATURE) {
    throw new VpkError('Signature VPK absente');
  }
  const version = buffer.readUInt32LE(4);
  if (version !== 1 && version !== 2)
    throw new VpkError(`Version VPK non prise en charge : ${version}`);
  const headerSize = version === 2 ? 28 : 12;
  if (buffer.length < headerSize) throw new VpkError('En-tête VPK tronqué');
  const treeSize = buffer.readUInt32LE(8);
  const treeEnd = headerSize + treeSize;
  if (treeEnd > buffer.length) throw new VpkError('Arborescence VPK tronquée');

  const reader = new Reader(buffer, headerSize, treeEnd);
  const entries = new Map<string, VpkEntry>();
  for (;;) {
    const extension = reader.string();
    if (extension === '') break;
    for (;;) {
      const directory = reader.string();
      if (directory === '') break;
      for (;;) {
        const name = reader.string();
        if (name === '') break;
        const crc32 = reader.u32();
        const preloadSize = reader.u16();
        const archiveIndex = reader.u16();
        const offset = reader.u32();
        const length = reader.u32();
        if (reader.u16() !== ENTRY_TERMINATOR) throw new VpkError('Entrée VPK invalide');
        const path = `${directory === ' ' ? '' : `${directory}/`}${name}${
          extension === ' ' ? '' : `.${extension}`
        }`;
        if (keep(path)) {
          entries.set(path, {
            path,
            crc32,
            preload: reader.bytes(preloadSize),
            archiveIndex,
            offset,
            length,
          });
        } else {
          reader.skip(preloadSize);
        }
      }
    }
  }
  return { version, dataOffset: treeEnd, entries };
}

/** Nom de l'archive de données d'une entrée (pak01_007.vpk pour l'index 7). */
export function archiveFileName(prefix: string, archiveIndex: number): string {
  return `${prefix}${String(archiveIndex).padStart(3, '0')}.vpk`;
}

/** Bloc d'un fichier du dépôt Steam (1 Mio au plus, compressé et chiffré sur le CDN). */
export interface DepotChunk {
  sha: string;
  offset: number;
  size: number;
  compressedSize: number;
}

/** Blocs recouvrant la plage [offset, offset + length[ d'un fichier, dans l'ordre. */
export function chunksForRange(chunks: DepotChunk[], offset: number, length: number): DepotChunk[] {
  if (length <= 0) return [];
  const end = offset + length;
  return chunks
    .filter((chunk) => chunk.offset < end && chunk.offset + chunk.size > offset)
    .sort((left, right) => left.offset - right.offset);
}

/** Reconstitue la plage demandée à partir des blocs téléchargés (contigus). */
export function assembleRange(
  parts: { chunk: DepotChunk; data: Buffer }[],
  offset: number,
  length: number,
): Buffer {
  const first = parts[0];
  if (!first) throw new VpkError('Aucun bloc pour la plage demandée');
  let expected = first.chunk.offset;
  for (const part of parts) {
    if (part.chunk.offset !== expected || part.data.length !== part.chunk.size) {
      throw new VpkError('Blocs non contigus ou de taille inattendue');
    }
    expected += part.chunk.size;
  }
  if (first.chunk.offset > offset || expected < offset + length) {
    throw new VpkError('Blocs insuffisants pour la plage demandée');
  }
  const joined = Buffer.concat(parts.map((part) => part.data));
  const start = offset - first.chunk.offset;
  return joined.subarray(start, start + length);
}
