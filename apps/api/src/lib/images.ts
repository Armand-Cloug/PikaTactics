/**
 * Identification d'image par signature binaire (jamais par l'extension ni le
 * Content-Type déclaré) et lecture des dimensions sans décodage. Formats
 * acceptés : PNG, WebP, JPEG. Le SVG est exclu (script embarquable).
 */
export type ImageMime = 'image/png' | 'image/webp' | 'image/jpeg';

export interface ImageInfo {
  mime: ImageMime;
  extension: 'png' | 'webp' | 'jpg';
  width: number;
  height: number;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function startsWith(buffer: Buffer, bytes: readonly number[], offset = 0): boolean {
  return bytes.every((byte, index) => buffer[offset + index] === byte);
}

function ascii(buffer: Buffer, offset: number, length: number): string {
  return buffer.toString('latin1', offset, offset + length);
}

function png(buffer: Buffer): ImageInfo | null {
  if (buffer.length < 33 || !startsWith(buffer, PNG_SIGNATURE)) return null;
  if (ascii(buffer, 12, 4) !== 'IHDR') return null;
  return {
    mime: 'image/png',
    extension: 'png',
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

function webp(buffer: Buffer): ImageInfo | null {
  if (buffer.length < 30 || ascii(buffer, 0, 4) !== 'RIFF' || ascii(buffer, 8, 4) !== 'WEBP') {
    return null;
  }
  const chunk = ascii(buffer, 12, 4);
  let width: number;
  let height: number;
  if (chunk === 'VP8 ') {
    if (!startsWith(buffer, [0x9d, 0x01, 0x2a], 23)) return null;
    width = buffer.readUInt16LE(26) & 0x3fff;
    height = buffer.readUInt16LE(28) & 0x3fff;
  } else if (chunk === 'VP8L') {
    if (buffer[20] !== 0x2f) return null;
    const bits = buffer.readUInt32LE(21);
    width = (bits & 0x3fff) + 1;
    height = ((bits >> 14) & 0x3fff) + 1;
  } else if (chunk === 'VP8X') {
    width = buffer.readUIntLE(24, 3) + 1;
    height = buffer.readUIntLE(27, 3) + 1;
  } else {
    return null;
  }
  return { mime: 'image/webp', extension: 'webp', width, height };
}

/** Marqueurs SOF porteurs des dimensions (hors DHT 0xC4, JPG 0xC8, DAC 0xCC). */
const SOF_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

function jpeg(buffer: Buffer): ImageInfo | null {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) return null;
    const marker = buffer[offset + 1] ?? 0;
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      offset += 2;
      continue;
    }
    const length = buffer.readUInt16BE(offset + 2);
    if (length < 2) return null;
    if (SOF_MARKERS.has(marker)) {
      return {
        mime: 'image/jpeg',
        extension: 'jpg',
        height: buffer.readUInt16BE(offset + 5),
        width: buffer.readUInt16BE(offset + 7),
      };
    }
    offset += 2 + length;
  }
  return null;
}

export function inspectImage(buffer: Buffer): ImageInfo | null {
  const info = png(buffer) ?? webp(buffer) ?? jpeg(buffer);
  if (!info || info.width <= 0 || info.height <= 0) return null;
  return info;
}
