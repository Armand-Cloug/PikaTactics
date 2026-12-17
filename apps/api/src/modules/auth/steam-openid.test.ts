import { describe, expect, it, vi } from 'vitest';
import {
  buildSteamLoginUrl,
  parseNonceTimestamp,
  STEAM_OPENID_ENDPOINT,
  SteamAuthError,
  verifySteamAssertion,
  type FetchLike,
} from './steam-openid';

const RETURN_TO = 'https://pika.example/api/v1/auth/steam/callback?state=abc123';
const STEAM_ID = '76561197960287930';
const NOW = Date.parse('2026-12-17T12:00:00Z');

function assertion(overrides: Record<string, string | undefined> = {}): Record<string, unknown> {
  const base: Record<string, string | undefined> = {
    state: 'abc123',
    'openid.ns': 'http://specs.openid.net/auth/2.0',
    'openid.mode': 'id_res',
    'openid.op_endpoint': STEAM_OPENID_ENDPOINT,
    'openid.claimed_id': `https://steamcommunity.com/openid/id/${STEAM_ID}`,
    'openid.identity': `https://steamcommunity.com/openid/id/${STEAM_ID}`,
    'openid.return_to': RETURN_TO,
    'openid.response_nonce': '2026-12-17T11:59:30ZaBcDeF',
    'openid.assoc_handle': '1234567890',
    'openid.signed': 'signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle',
    'openid.sig': 'c2lnbmF0dXJl',
    ...overrides,
  };
  return Object.fromEntries(Object.entries(base).filter(([, value]) => value !== undefined));
}

function steamReplies(body: string, status = 200): FetchLike {
  return vi.fn(async () => new Response(body, { status }));
}

const VALID = 'ns:http://specs.openid.net/auth/2.0\nis_valid:true\n';

describe('buildSteamLoginUrl', () => {
  it('construit une requête checkid_setup OpenID 2.0 vers Steam', () => {
    const url = new URL(buildSteamLoginUrl({ returnTo: RETURN_TO, realm: 'https://pika.example' }));
    expect(url.origin + url.pathname).toBe(STEAM_OPENID_ENDPOINT);
    expect(url.searchParams.get('openid.mode')).toBe('checkid_setup');
    expect(url.searchParams.get('openid.return_to')).toBe(RETURN_TO);
    expect(url.searchParams.get('openid.realm')).toBe('https://pika.example');
    expect(url.searchParams.get('openid.claimed_id')).toBe(
      'http://specs.openid.net/auth/2.0/identifier_select',
    );
  });
});

describe('parseNonceTimestamp', () => {
  it('lit l’horodatage ISO en tête du nonce', () => {
    expect(parseNonceTimestamp('2026-12-17T11:59:30Zxyz')).toBe(Date.parse('2026-12-17T11:59:30Z'));
    expect(parseNonceTimestamp('garbage')).toBeNull();
  });
});

describe('verifySteamAssertion', () => {
  const verify = (query: Record<string, unknown>, fetchImpl: FetchLike = steamReplies(VALID)) =>
    verifySteamAssertion({ query, expectedReturnTo: RETURN_TO, fetchImpl, now: NOW });

  it('accepte une assertion valide confirmée par Steam et renvoie le SteamID64 en chaîne', async () => {
    const fetchImpl = steamReplies(VALID);
    const result = await verify(assertion(), fetchImpl);
    expect(result.steamId64).toBe(STEAM_ID);
    expect(typeof result.steamId64).toBe('string');
    const [url, init] = (fetchImpl as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(url).toBe(STEAM_OPENID_ENDPOINT);
    const body = new URLSearchParams(String(init.body));
    expect(body.get('openid.mode')).toBe('check_authentication');
    expect(body.get('openid.sig')).toBe('c2lnbmF0dXJl');
    expect(body.has('state')).toBe(false);
  });

  it('refuse si Steam répond is_valid:false', async () => {
    await expect(
      verify(assertion(), steamReplies('ns:http://specs.openid.net/auth/2.0\nis_valid:false\n')),
    ).rejects.toThrow(SteamAuthError);
  });

  it('refuse un fournisseur autre que Steam', async () => {
    await expect(
      verify(assertion({ 'openid.op_endpoint': 'https://evil.example/openid/login' })),
    ).rejects.toThrow('fournisseur');
  });

  it('refuse un claimed_id hors domaine Steam ou incohérent avec identity', async () => {
    await expect(
      verify(assertion({ 'openid.claimed_id': `https://evil.example/openid/id/${STEAM_ID}` })),
    ).rejects.toThrow();
    await expect(
      verify(
        assertion({ 'openid.identity': 'https://steamcommunity.com/openid/id/76561197960287931' }),
      ),
    ).rejects.toThrow('identité');
  });

  it('refuse un return_to modifié (autre état, autre hôte, paramètre ajouté)', async () => {
    for (const returnTo of [
      'https://pika.example/api/v1/auth/steam/callback?state=other',
      'https://evil.example/api/v1/auth/steam/callback?state=abc123',
      `${RETURN_TO}&extra=1`,
    ]) {
      await expect(verify(assertion({ 'openid.return_to': returnTo }))).rejects.toThrow(
        'return_to',
      );
    }
  });

  it('refuse si un champ requis n’est pas signé', async () => {
    await expect(
      verify(
        assertion({
          'openid.signed': 'signed,op_endpoint,claimed_id,identity,return_to,assoc_handle',
        }),
      ),
    ).rejects.toThrow('non signé');
  });

  it('refuse un nonce expiré ou dans le futur', async () => {
    await expect(
      verify(assertion({ 'openid.response_nonce': '2026-12-17T11:50:00Zold' })),
    ).rejects.toThrow('expiré');
    await expect(
      verify(assertion({ 'openid.response_nonce': '2026-12-17T12:05:00Zfuture' })),
    ).rejects.toThrow('expiré');
  });

  it('signale une annulation par l’utilisateur', async () => {
    await expect(verify(assertion({ 'openid.mode': 'cancel' }))).rejects.toThrow('annulée');
  });

  it('refuse les paramètres répétés (tableaux)', async () => {
    await expect(verify({ ...assertion(), 'openid.claimed_id': ['a', 'b'] })).rejects.toThrow(
      'invalide',
    );
  });

  it('n’appelle pas Steam si un contrôle local échoue', async () => {
    const fetchImpl = steamReplies(VALID);
    await expect(
      verify(assertion({ 'openid.mode': 'checkid_setup' }), fetchImpl),
    ).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('traduit une indisponibilité réseau en refus', async () => {
    const failing: FetchLike = vi.fn(async () => {
      throw new Error('ECONNRESET');
    });
    await expect(verify(assertion(), failing)).rejects.toThrow('indisponible');
  });

  it('refuse un SteamID64 hors plage individuelle', async () => {
    await expect(
      verify(
        assertion({
          'openid.claimed_id': 'https://steamcommunity.com/openid/id/12345678901234567',
          'openid.identity': 'https://steamcommunity.com/openid/id/12345678901234567',
        }),
      ),
    ).rejects.toThrow('SteamID64');
  });
});
