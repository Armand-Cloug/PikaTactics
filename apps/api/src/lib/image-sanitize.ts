import { inspectImage, type ImageInfo } from './images';

/**
 * Nettoyage des images téléversées par les utilisateurs (captures de lineups,
 * v0.5), sans décodage ni dépendance native : le fichier est reconstruit à
 * partir des seuls blocs nécessaires à l'affichage.
 *
 * - retire les métadonnées (EXIF : position GPS, appareil, date ; XMP ; textes,
 *   commentaires) ;
 * - retire tout ce qui suit la fin de l'image (fichiers « polyglottes ») ;
 * - refuse les images animées (APNG, WebP animé).
 *
 * Le résultat est réidentifié : même format, mêmes dimensions.
 */
export type SanitizeResult =
  { ok: true; content: Buffer; image: ImageInfo } | { ok: false; reason: 'format' | 'animated' };

class Animated extends Error {}
class Invalid extends Error {}

const PNG_KEEP = new Set([
  'IHDR',
  'PLTE',
  'IDAT',
  'IEND',
  'tRNS',
  'gAMA',
  'cHRM',
  'sRGB',
  'iCCP',
  'sBIT',
  'pHYs',
  'bKGD',
]);
const PNG_ANIMATION = new Set(['acTL', 'fcTL', 'fdAT']);

function sanitizePng(buffer: Buffer): Buffer {
  const parts: Buffer[] = [buffer.subarray(0, 8)];
  let offset = 8;
  let first = true;
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('latin1', offset + 4, offset + 8);
    if (!/^[A-Za-z]{4}$/.test(type)) throw new Invalid();
    if (first && type !== 'IHDR') throw new Invalid();
    first = false;
    const end = offset + 12 + length;
    if (end > buffer.length) throw new Invalid();
    if (PNG_ANIMATION.has(type)) throw new Animated();
    if (PNG_KEEP.has(type)) parts.push(buffer.subarray(offset, end));
    offset = end;
    // Tout ce qui suit IEND est ignoré.
    if (type === 'IEND') return Buffer.concat(parts);
  }
  throw new Invalid();
}

/** Segments JPEG conservés (hors APPn, gérés à part) : tables, trames, balayages. */
const JPEG_KEEP = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcc, 0xcd, 0xce, 0xcf, 0xda,
  0xdb, 0xdc, 0xdd,
]);

function keepJpegApp(marker: number, segment: Buffer): boolean {
  const id = (text: string) => segment.toString('latin1', 4, 4 + text.length) === text;
  if (marker === 0xe0) return id('JFIF\0');
  if (marker === 0xe2) return id('ICC_PROFILE\0');
  if (marker === 0xee) return id('Adobe');
  return false;
}

function sanitizeJpeg(buffer: Buffer): Buffer {
  const parts: Buffer[] = [buffer.subarray(0, 2)];
  let offset = 2;
  while (offset + 1 < buffer.length) {
    if (buffer[offset] !== 0xff) throw new Invalid();
    const marker = buffer[offset + 1] ?? 0;
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    if (marker === 0xd9) {
      parts.push(buffer.subarray(offset, offset + 2));
      // Tout ce qui suit EOI est ignoré.
      return Buffer.concat(parts);
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      throw new Invalid();
    }
    if (offset + 4 > buffer.length) throw new Invalid();
    const length = buffer.readUInt16BE(offset + 2);
    const end = offset + 2 + length;
    if (length < 2 || end > buffer.length) throw new Invalid();
    const segment = buffer.subarray(offset, end);
    if (
      JPEG_KEEP.has(marker) ||
      (marker >= 0xe0 && marker <= 0xef && keepJpegApp(marker, segment))
    ) {
      parts.push(segment);
    }
    offset = end;
    if (marker === 0xda) {
      // Données compressées : jusqu'au prochain marqueur (hors octets de
      // bourrage 0xFF00 et marqueurs de redémarrage RSTn).
      const start = offset;
      while (offset + 1 < buffer.length) {
        if (buffer[offset] === 0xff) {
          const next = buffer[offset + 1] ?? 0;
          if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) {
            offset += 2;
            continue;
          }
          if (next !== 0xff) break;
        }
        offset += 1;
      }
      parts.push(buffer.subarray(start, offset));
    }
  }
  throw new Invalid();
}

const WEBP_KEEP = new Set(['VP8X', 'VP8 ', 'VP8L', 'ALPH', 'ICCP']);
const VP8X_ANIMATION = 0x02;
const VP8X_XMP = 0x04;
const VP8X_EXIF = 0x08;

function sanitizeWebp(buffer: Buffer): Buffer {
  const declared = buffer.readUInt32LE(4);
  const end = 8 + declared;
  if (end > buffer.length || declared < 4) throw new Invalid();
  const chunks: Buffer[] = [];
  let offset = 12;
  while (offset + 8 <= end) {
    const fourcc = buffer.toString('latin1', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const dataEnd = offset + 8 + size;
    if (dataEnd > end) throw new Invalid();
    const chunkEnd = Math.min(end, dataEnd + (size & 1));
    if (fourcc === 'ANIM' || fourcc === 'ANMF') throw new Animated();
    if (WEBP_KEEP.has(fourcc)) {
      const chunk = Buffer.from(buffer.subarray(offset, chunkEnd));
      if (fourcc === 'VP8X') {
        const flags = chunk[8] ?? 0;
        if (flags & VP8X_ANIMATION) throw new Animated();
        chunk[8] = flags & ~(VP8X_EXIF | VP8X_XMP);
      }
      // Remplissage : un bloc de taille impaire est suivi d'un octet nul.
      chunks.push(
        size & 1 && chunkEnd === dataEnd ? Buffer.concat([chunk, Buffer.alloc(1)]) : chunk,
      );
    }
    offset = chunkEnd;
  }
  if (chunks.length === 0) throw new Invalid();
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(4 + body.length, 4);
  header.write('WEBP', 8, 'latin1');
  return Buffer.concat([header, body]);
}

export function sanitizeImage(buffer: Buffer): SanitizeResult {
  const original = inspectImage(buffer);
  if (!original) return { ok: false, reason: 'format' };
  try {
    const content =
      original.mime === 'image/png'
        ? sanitizePng(buffer)
        : original.mime === 'image/jpeg'
          ? sanitizeJpeg(buffer)
          : sanitizeWebp(buffer);
    const image = inspectImage(content);
    if (
      !image ||
      image.mime !== original.mime ||
      image.width !== original.width ||
      image.height !== original.height
    ) {
      return { ok: false, reason: 'format' };
    }
    return { ok: true, content, image };
  } catch (error) {
    if (error instanceof Animated) return { ok: false, reason: 'animated' };
    if (error instanceof Invalid || error instanceof RangeError) {
      return { ok: false, reason: 'format' };
    }
    throw error;
  }
}
