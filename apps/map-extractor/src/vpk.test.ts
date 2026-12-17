import { describe, expect, it } from 'vitest';
import { buildVpk } from './test-support/vpk-builder';
import {
  VPK_DIRECTORY_ARCHIVE,
  VpkError,
  archiveFileName,
  assembleRange,
  chunksForRange,
  parseVpkDirectory,
  type DepotChunk,
} from './vpk';

describe('index VPK', () => {
  const { directory, archives } = buildVpk([
    { path: 'panorama/images/a.vtex_c', data: Buffer.from('alpha') },
    { path: 'resource/overviews/de_x.txt', data: Buffer.from('overview'), preload: 3 },
    { path: 'resource/inline.txt', data: Buffer.from('inline'), archive: VPK_DIRECTORY_ARCHIVE },
    { path: 'README', data: Buffer.from('root') },
  ]);

  it('lit chemins, archives, positions, préchargement', () => {
    const index = parseVpkDirectory(directory);
    expect([...index.entries.keys()].sort()).toEqual([
      'README',
      'panorama/images/a.vtex_c',
      'resource/inline.txt',
      'resource/overviews/de_x.txt',
    ]);
    const overview = index.entries.get('resource/overviews/de_x.txt');
    expect(overview?.preload.toString()).toBe('ove');
    expect(overview?.length).toBe(5);
    const archive = archives.get(0) ?? Buffer.alloc(0);
    const a = index.entries.get('panorama/images/a.vtex_c');
    expect(archive.subarray(a?.offset, (a?.offset ?? 0) + (a?.length ?? 0)).toString()).toBe(
      'alpha',
    );
    const inline = index.entries.get('resource/inline.txt');
    expect(inline?.archiveIndex).toBe(VPK_DIRECTORY_ARCHIVE);
    const start = index.dataOffset + (inline?.offset ?? 0);
    expect(directory.subarray(start, start + (inline?.length ?? 0)).toString()).toBe('inline');
  });

  it('filtre les chemins pendant la lecture', () => {
    const index = parseVpkDirectory(directory, (path) => path.startsWith('resource/'));
    expect(index.entries.size).toBe(2);
  });

  it('refuse un fichier qui n’est pas un index VPK ou tronqué', () => {
    expect(() => parseVpkDirectory(Buffer.from('not a vpk at all'))).toThrow(VpkError);
    expect(() => parseVpkDirectory(directory.subarray(0, 40))).toThrow(VpkError);
  });

  it('nomme les archives de données sur trois chiffres', () => {
    expect(archiveFileName('game/csgo/pak01_', 7)).toBe('game/csgo/pak01_007.vpk');
    expect(archiveFileName('game/csgo/pak01_', 463)).toBe('game/csgo/pak01_463.vpk');
  });
});

describe('plages de blocs du dépôt', () => {
  const chunks: DepotChunk[] = [0, 1, 2, 3].map((index) => ({
    sha: `sha${index}`,
    offset: index * 10,
    size: 10,
    compressedSize: 4,
  }));
  const data = Buffer.from('0123456789abcdefghijABCDEFGHIJklmnopqrst');

  it('sélectionne uniquement les blocs recouvrant la plage', () => {
    expect(chunksForRange(chunks, 12, 5).map((chunk) => chunk.sha)).toEqual(['sha1']);
    expect(chunksForRange(chunks, 8, 15).map((chunk) => chunk.sha)).toEqual([
      'sha0',
      'sha1',
      'sha2',
    ]);
    expect(chunksForRange(chunks, 20, 0)).toEqual([]);
  });

  it('reconstitue la plage et refuse des blocs incohérents', () => {
    const parts = chunksForRange(chunks, 8, 15).map((chunk) => ({
      chunk,
      data: data.subarray(chunk.offset, chunk.offset + chunk.size),
    }));
    expect(assembleRange(parts, 8, 15).toString()).toBe(data.subarray(8, 23).toString());
    expect(() =>
      assembleRange(
        [parts[0], parts[2]].filter((part) => part !== undefined),
        8,
        15,
      ),
    ).toThrow(VpkError);
    expect(() => assembleRange([], 0, 1)).toThrow(VpkError);
  });
});
