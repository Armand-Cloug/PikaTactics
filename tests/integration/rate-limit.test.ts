import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHarness, resetData, type Harness } from './harness';

/**
 * Limite de débit globale (par adresse cliente, fenêtre d'une minute, Redis).
 * Derrière le proxy (Traefik, rendu serveur du web), l'adresse prise en compte
 * est celle transmise par `x-forwarded-for` depuis un proxy de confiance :
 * chaque utilisateur a son propre compteur.
 */
const LIMIT = 10;

describe('limite de débit globale', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness({ globalRateLimit: LIMIT });
  });
  afterAll(async () => h.close());
  beforeEach(async () => resetData(h));

  const get = (ip: string) =>
    h.app.inject({
      method: 'GET',
      url: '/api/v1/auth/session',
      headers: { 'x-forwarded-for': ip },
    });

  it('429 au-delà de la limite, par adresse cliente', async () => {
    for (let index = 0; index < LIMIT; index += 1) {
      expect((await get('203.0.113.10')).statusCode).toBe(200);
    }
    const limited = await get('203.0.113.10');
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toMatchObject({ error: { code: 'RATE_LIMITED' } });
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    // Un autre client derrière le même proxy garde son propre compteur.
    expect((await get('203.0.113.11')).statusCode).toBe(200);
  });

  it('x-forwarded-for ignoré quand la connexion ne vient pas d’un proxy de confiance', async () => {
    const fromPublic = (forwarded: string) =>
      h.app.inject({
        method: 'GET',
        url: '/api/v1/auth/session',
        remoteAddress: '198.51.100.7',
        headers: { 'x-forwarded-for': forwarded },
      });
    for (let index = 0; index < LIMIT; index += 1) {
      expect((await fromPublic(`192.0.2.${index + 1}`)).statusCode).toBe(200);
    }
    // Changer l'en-tête ne contourne pas la limite.
    expect((await fromPublic('192.0.2.200')).statusCode).toBe(429);
  });
});
