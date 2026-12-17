import { crc32 } from 'node:zlib';
import { VPK_DIRECTORY_ARCHIVE, VPK_SIGNATURE } from '../vpk';

/** Fichier à placer dans une archive VPK de test. */
export interface TestVpkFile {
  path: string;
  data: Buffer;
  /** Archive de données (0x7fff = dans l'index). Par défaut : archive 0. */
  archive?: number;
  /** Octets placés en tête dans l'index (« preload »). */
  preload?: number;
  /** CRC volontairement faux. */
  corruptCrc?: boolean;
}

/** Construit un index VPK v2 et ses archives de données (tests uniquement). */
export function buildVpk(files: TestVpkFile[]): {
  directory: Buffer;
  archives: Map<number, Buffer>;
} {
  const tree = new Map<string, Map<string, TestVpkFile[]>>();
  for (const file of files) {
    const slash = file.path.lastIndexOf('/');
    const directory = slash === -1 ? ' ' : file.path.slice(0, slash);
    const base = file.path.slice(slash + 1);
    const dot = base.lastIndexOf('.');
    const extension = dot === -1 ? ' ' : base.slice(dot + 1);
    const byDirectory = tree.get(extension) ?? new Map<string, TestVpkFile[]>();
    tree.set(extension, byDirectory);
    const list = byDirectory.get(directory) ?? [];
    byDirectory.set(directory, list);
    list.push(file);
  }

  const archives = new Map<number, Buffer[]>();
  const archiveSizes = new Map<number, number>();
  const parts: Buffer[] = [];
  const text = (value: string) => Buffer.concat([Buffer.from(value, 'utf8'), Buffer.from([0])]);
  for (const [extension, byDirectory] of tree) {
    parts.push(text(extension));
    for (const [directory, list] of byDirectory) {
      parts.push(text(directory));
      for (const file of list) {
        const base = file.path.slice(file.path.lastIndexOf('/') + 1);
        const dot = base.lastIndexOf('.');
        parts.push(text(dot === -1 ? base : base.slice(0, dot)));
        const preloadSize = file.preload ?? 0;
        const preload = file.data.subarray(0, preloadSize);
        const rest = file.data.subarray(preloadSize);
        const archive = file.archive ?? 0;
        const offset = archiveSizes.get(archive) ?? 0;
        archiveSizes.set(archive, offset + rest.length);
        archives.set(archive, [...(archives.get(archive) ?? []), rest]);
        const entry = Buffer.alloc(18);
        const crc = crc32(file.data) >>> 0;
        entry.writeUInt32LE(file.corruptCrc ? (crc ^ 1) >>> 0 : crc, 0);
        entry.writeUInt16LE(preloadSize, 4);
        entry.writeUInt16LE(archive, 6);
        entry.writeUInt32LE(offset, 8);
        entry.writeUInt32LE(rest.length, 12);
        entry.writeUInt16LE(0xffff, 16);
        parts.push(entry, preload);
      }
      parts.push(Buffer.from([0]));
    }
    parts.push(Buffer.from([0]));
  }
  parts.push(Buffer.from([0]));
  const treeBuffer = Buffer.concat(parts);
  const inline = Buffer.concat(archives.get(VPK_DIRECTORY_ARCHIVE) ?? []);
  const header = Buffer.alloc(28);
  header.writeUInt32LE(VPK_SIGNATURE, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(treeBuffer.length, 8);
  header.writeUInt32LE(inline.length, 12);
  const result = new Map<number, Buffer>();
  for (const [index, list] of archives) {
    if (index !== VPK_DIRECTORY_ARCHIVE) result.set(index, Buffer.concat(list));
  }
  return { directory: Buffer.concat([header, treeBuffer, inline]), archives: result };
}
