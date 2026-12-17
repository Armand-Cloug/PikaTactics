import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { AssetStore } from './asset-store';
import { inspectImage } from './images';

/** PNG minimal : signature + bloc IHDR (dimensions lues sans décodage). */
export function fakePng(width: number, height: number): Buffer {
  const header = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(header, 0);
  header.writeUInt32BE(13, 8);
  header.write('IHDR', 12, 'latin1');
  header.writeUInt32BE(width, 16);
  header.writeUInt32BE(height, 20);
  return header;
}

function fakeWebpLossless(width: number, height: number): Buffer {
  const buffer = Buffer.alloc(30);
  buffer.write('RIFF', 0, 'latin1');
  buffer.writeUInt32LE(22, 4);
  buffer.write('WEBP', 8, 'latin1');
  buffer.write('VP8L', 12, 'latin1');
  buffer.writeUInt32LE(10, 16);
  buffer[20] = 0x2f;
  buffer.writeUInt32LE(((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14), 21);
  return buffer;
}

function fakeJpeg(width: number, height: number): Buffer {
  return Buffer.from([
    0xff,
    0xd8,
    0xff,
    0xe0,
    0x00,
    0x04,
    0x00,
    0x00,
    0xff,
    0xc0,
    0x00,
    0x11,
    0x08,
    (height >> 8) & 0xff,
    height & 0xff,
    (width >> 8) & 0xff,
    width & 0xff,
    0x03,
    0,
    0,
    0,
    0,
    0,
  ]);
}

describe('inspectImage', () => {
  it('PNG, WebP, JPEG : type et dimensions', () => {
    expect(inspectImage(fakePng(1024, 1024))).toEqual({
      mime: 'image/png',
      extension: 'png',
      width: 1024,
      height: 1024,
    });
    expect(inspectImage(fakeWebpLossless(2048, 2048))).toMatchObject({
      mime: 'image/webp',
      width: 2048,
      height: 2048,
    });
    expect(inspectImage(fakeJpeg(800, 600))).toMatchObject({
      mime: 'image/jpeg',
      width: 800,
      height: 600,
    });
  });

  it('refuse SVG, HTML, données tronquées, dimensions nulles', () => {
    expect(inspectImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(inspectImage(Buffer.from('<!doctype html><script>alert(1)</script>'))).toBeNull();
    expect(inspectImage(fakePng(1024, 1024).subarray(0, 20))).toBeNull();
    expect(inspectImage(fakePng(0, 10))).toBeNull();
    expect(inspectImage(Buffer.alloc(0))).toBeNull();
  });
});

describe('AssetStore', () => {
  const directories: string[] = [];
  afterAll(async () => {
    await Promise.all(directories.map((directory) => rm(directory, { recursive: true })));
  });

  it('adresse par contenu, idempotent, refuse les clés arbitraires', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'pika-assets-'));
    directories.push(directory);
    const store = new AssetStore(directory);
    const content = fakePng(4, 4);
    const key = await store.put(content, 'png');
    expect(key).toMatch(/^[a-f0-9]{64}\.png$/);
    expect(await store.put(content, 'png')).toBe(key);
    expect(await store.exists(key)).toBe(true);
    expect(AssetStore.isValidKey('../../etc/passwd')).toBe(false);
    expect(() => store.read('../x.png')).toThrow();
    await store.remove(key);
    expect(await store.exists(key)).toBe(false);
  });
});
