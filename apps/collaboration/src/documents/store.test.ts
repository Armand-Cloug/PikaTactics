import { describe, expect, it, vi } from 'vitest';
import { DocumentStore, StaleDocumentError, parseDocumentName } from './store';

const NAME = 'strategy:abcdefghijklmnopqrstu:3';

describe('parseDocumentName', () => {
  it('lit identifiant et époque, refuse le reste', () => {
    expect(parseDocumentName(NAME)).toEqual({ strategyId: 'abcdefghijklmnopqrstu', epoch: 3 });
    for (const name of [
      'strategy:abcdefghijklmnopqrstu',
      'strategy:abc:0',
      'team:abcdefghijklmnopqrstu:0',
      'strategy:abcdefghijklmnopqrstu:01',
      'strategy:ABCDEFGHIJKLMNOPQRSTU:0',
      'strategy:abcdefghijklmnopqrstu:-1',
    ]) {
      expect(parseDocumentName(name)).toBeNull();
    }
  });
});

describe('DocumentStore', () => {
  const options = { apiUrl: 'http://api:4000', internalToken: 't'.repeat(32) };

  it('charge l’état (base64) avec le jeton interne', async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({ epoch: 3, state: Buffer.from([1, 2, 3]).toString('base64'), document: {} }),
    );
    const store = new DocumentStore({ ...options, fetchImpl });
    const loaded = await store.load(NAME);
    expect([...(loaded.state ?? [])]).toEqual([1, 2, 3]);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe(
      `http://api:4000/internal/collab/documents/${encodeURIComponent(NAME)}`,
    );
    expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${'t'.repeat(32)}`);
  });

  it('409 / 404 : session périmée ; autre erreur : exception (nouvel essai)', async () => {
    for (const status of [404, 409]) {
      const store = new DocumentStore({
        ...options,
        fetchImpl: vi.fn(async () => new Response(null, { status })),
      });
      await expect(store.load(NAME)).rejects.toBeInstanceOf(StaleDocumentError);
      await expect(
        store.store(NAME, {
          state: new Uint8Array([1]),
          document: {},
          editorId: null,
          kind: 'update',
        }),
      ).rejects.toBeInstanceOf(StaleDocumentError);
    }
    const failing = new DocumentStore({
      ...options,
      fetchImpl: vi.fn(async () => new Response(null, { status: 503 })),
    });
    await expect(failing.load(NAME)).rejects.not.toBeInstanceOf(StaleDocumentError);
  });

  it('enregistre état et document', async () => {
    const fetchImpl = vi.fn(async () => Response.json({ revision: 7, epoch: 3 }));
    const store = new DocumentStore({ ...options, fetchImpl });
    const result = await store.store(NAME, {
      state: new Uint8Array([9, 9]),
      document: { version: 3 },
      editorId: 'u1',
      kind: 'update',
    });
    expect(result).toEqual({ revision: 7, epoch: 3 });
    const [, init] = fetchImpl.mock.calls[0] as unknown as [URL, RequestInit];
    expect(init.method).toBe('PUT');
    expect(JSON.parse(String(init.body))).toEqual({
      state: Buffer.from([9, 9]).toString('base64'),
      document: { version: 3 },
      editorId: 'u1',
      kind: 'update',
    });
  });
});
