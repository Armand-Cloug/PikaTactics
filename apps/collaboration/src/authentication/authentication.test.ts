import { describe, expect, it, vi } from 'vitest';
import { authorizeDocumentAccess } from './authorize';
import { sessionTokenFromCookieHeader } from './cookies';

const TOKEN = 'a'.repeat(43);

describe('sessionTokenFromCookieHeader', () => {
  it('lit le cookie adapté au mode (HTTP / HTTPS)', () => {
    expect(sessionTokenFromCookieHeader(`foo=1; pika_session=${TOKEN}`, false)).toBe(TOKEN);
    expect(sessionTokenFromCookieHeader(`__Host-pika_session=${TOKEN}`, true)).toBe(TOKEN);
    expect(sessionTokenFromCookieHeader(`pika_session=${TOKEN}`, true)).toBeNull();
  });
  it('refuse un jeton mal formé ou absent', () => {
    expect(sessionTokenFromCookieHeader('pika_session=../../etc', false)).toBeNull();
    expect(sessionTokenFromCookieHeader(null, false)).toBeNull();
  });
});

describe('authorizeDocumentAccess', () => {
  const base = {
    apiUrl: 'http://api:4000',
    internalToken: 't'.repeat(32),
    sessionToken: TOKEN,
    documentName: 'strategy:abc',
  };

  it('transmet la décision de l’API', async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({ allowed: true, readOnly: false, user: { id: 'u1', name: 'Pika' } }),
    );
    await expect(authorizeDocumentAccess({ ...base, fetchImpl })).resolves.toMatchObject({
      allowed: true,
    });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe('http://api:4000/internal/collab/authorize');
    expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${'t'.repeat(32)}`);
  });

  it('refuse en cas d’erreur, de réponse invalide ou d’indisponibilité (fail closed)', async () => {
    const cases = [
      vi.fn(async () => new Response('oops', { status: 500 })),
      vi.fn(async () => Response.json({ allowed: 'yes' })),
      vi.fn(async () => {
        throw new Error('ECONNREFUSED');
      }),
    ];
    for (const fetchImpl of cases) {
      const decision = await authorizeDocumentAccess({ ...base, fetchImpl });
      expect(decision.allowed).toBe(false);
    }
  });
});
