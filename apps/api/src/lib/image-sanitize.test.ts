import { crc32, deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { sanitizeImage } from './image-sanitize';
import { inspectImage } from './images';

function chunk(type: string, data: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(data.length, 0);
  header.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([header.subarray(4), data])), 0);
  return Buffer.concat([header, data, crc]);
}

/** PNG RVB réel et décodable, avec blocs supplémentaires facultatifs. */
function png(width: number, height: number, extra: Buffer[] = []): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc((width * 3 + 1) * height, 0x40);
  for (let row = 0; row < height; row += 1) raw[row * (width * 3 + 1)] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    ...extra,
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function segment(marker: number, data: Buffer): Buffer {
  const header = Buffer.from([0xff, marker, 0, 0]);
  header.writeUInt16BE(data.length + 2, 2);
  return Buffer.concat([header, data]);
}

function jpeg(trailer: Buffer = Buffer.alloc(0)): Buffer {
  const sof = Buffer.from([8, 0, 32, 0, 48, 1, 1, 0x11, 0]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')),
    segment(0xe1, Buffer.from('Exif\0\0GPS 48.85N 2.35E', 'latin1')),
    segment(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta/>', 'latin1')),
    segment(0xfe, Buffer.from('commentaire privé', 'utf8')),
    segment(0xdb, Buffer.alloc(65, 1)),
    segment(0xc0, sof),
    segment(0xc4, Buffer.alloc(20, 2)),
    segment(0xda, Buffer.from([1, 1, 0, 0, 63, 0])),
    // Données compressées : bourrage 0xFF00 et marqueur RST0 inclus.
    Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]),
    Buffer.from([0xff, 0xd9]),
    trailer,
  ]);
}

function riffChunk(fourcc: string, data: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.write(fourcc, 0, 'latin1');
  header.writeUInt32LE(data.length, 4);
  return Buffer.concat([header, data, data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);
}

function webp(flags: number, chunks: Buffer[]): Buffer {
  const vp8x = Buffer.alloc(10);
  vp8x[0] = flags;
  vp8x.writeUIntLE(99, 4, 3);
  vp8x.writeUIntLE(49, 7, 3);
  const body = Buffer.concat([riffChunk('VP8X', vp8x), ...chunks]);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(4 + body.length, 4);
  header.write('WEBP', 8, 'latin1');
  return Buffer.concat([header, body]);
}

const text = (value: Buffer) => value.toString('latin1');

describe('nettoyage des images téléversées', () => {
  it('PNG : retire textes, EXIF et données après IEND', () => {
    const source = Buffer.concat([
      png(80, 64, [
        chunk('tEXt', Buffer.from('Author\0Jean Dupont', 'latin1')),
        chunk('eXIf', Buffer.from('GPS', 'latin1')),
        chunk('pHYs', Buffer.alloc(9)),
      ]),
      Buffer.from('<script>alert(1)</script>', 'latin1'),
    ]);
    const result = sanitizeImage(source);
    if (!result.ok) throw new Error(result.reason);
    expect(result.image).toMatchObject({ mime: 'image/png', width: 80, height: 64 });
    expect(text(result.content)).not.toContain('Jean Dupont');
    expect(text(result.content)).not.toContain('eXIf');
    expect(text(result.content)).not.toContain('<script>');
    expect(text(result.content)).toContain('pHYs');
    expect(result.content.subarray(-8, -4).toString('latin1')).toBe('IEND');
    // Un PNG déjà propre est conservé à l'identique.
    const clean = png(64, 64);
    const again = sanitizeImage(clean);
    expect(again.ok && again.content.equals(clean)).toBe(true);
  });

  it('PNG : refuse les images animées et les fichiers tronqués', () => {
    expect(sanitizeImage(png(64, 64, [chunk('acTL', Buffer.alloc(8))]))).toEqual({
      ok: false,
      reason: 'animated',
    });
    expect(sanitizeImage(png(64, 64).subarray(0, 60))).toEqual({ ok: false, reason: 'format' });
  });

  it('JPEG : garde les tables et le balayage, retire EXIF, XMP, commentaires et la suite', () => {
    const result = sanitizeImage(jpeg(Buffer.from('PK\x03\x04zip caché', 'latin1')));
    if (!result.ok) throw new Error(result.reason);
    expect(result.image).toMatchObject({ mime: 'image/jpeg', width: 48, height: 32 });
    const output = text(result.content);
    for (const removed of ['Exif', 'GPS', 'xmpmeta', 'commentaire', 'PK']) {
      expect(output).not.toContain(removed);
    }
    expect(output).toContain('JFIF');
    expect(result.content.includes(Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]))).toBe(
      true,
    );
    expect(result.content.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9]));
    // Sans fin d'image : refusé.
    const truncated = jpeg().subarray(0, -2);
    expect(sanitizeImage(truncated).ok).toBe(false);
  });

  it('WebP : retire EXIF et XMP, corrige les indicateurs, refuse l’animation', () => {
    const vp8l = Buffer.alloc(5);
    vp8l[0] = 0x2f;
    const source = webp(0x08 | 0x04 | 0x10, [
      riffChunk('ALPH', Buffer.alloc(3)),
      riffChunk('VP8L', vp8l),
      riffChunk('EXIF', Buffer.from('GPS secret', 'latin1')),
      riffChunk('XMP ', Buffer.from('<x:xmpmeta/>', 'latin1')),
    ]);
    const result = sanitizeImage(source);
    if (!result.ok) throw new Error(result.reason);
    expect(result.image).toMatchObject({ mime: 'image/webp', width: 100, height: 50 });
    expect(text(result.content)).not.toContain('GPS secret');
    expect(text(result.content)).not.toContain('xmpmeta');
    expect(result.content[20]).toBe(0x10);
    expect(result.content.readUInt32LE(4)).toBe(result.content.length - 8);
    expect(inspectImage(result.content)).toMatchObject({ width: 100, height: 50 });

    expect(sanitizeImage(webp(0x02, [riffChunk('VP8L', vp8l)]))).toEqual({
      ok: false,
      reason: 'animated',
    });
    expect(sanitizeImage(webp(0, [riffChunk('ANIM', Buffer.alloc(6))]))).toEqual({
      ok: false,
      reason: 'animated',
    });
  });

  it('refuse ce qui n’est pas une image reconnue (SVG, HTML)', () => {
    expect(sanitizeImage(Buffer.from('<svg onload="alert(1)"/>')).ok).toBe(false);
    expect(sanitizeImage(Buffer.from('<!doctype html><script></script>')).ok).toBe(false);
  });
});
