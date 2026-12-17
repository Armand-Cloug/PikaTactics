/**
 * Authentification Steam — OpenID 2.0 (et non OAuth 2.0 / OpenID Connect).
 *
 * Référence : https://partner.steamgames.com/doc/features/auth (« Signing in
 * from a website ») et la spécification OpenID Authentication 2.0, §11
 * (vérification des assertions positives) et §11.4.2 (vérification directe
 * auprès de l'OP par `check_authentication`).
 *
 * Steam ne transmet que l'identifiant revendiqué (`claimed_id`) contenant le
 * SteamID64. Aucun mot de passe ni jeton Steam ne transite par Pika Tactics.
 */
import { isSteamId64 } from '@pika-tactics/validation';

export const STEAM_OPENID_ENDPOINT = 'https://steamcommunity.com/openid/login';
const OPENID_NS = 'http://specs.openid.net/auth/2.0';
const IDENTIFIER_SELECT = 'http://specs.openid.net/auth/2.0/identifier_select';
const CLAIMED_ID_PATTERN = /^https?:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/;
/** Champs qui DOIVENT être couverts par la signature (OpenID 2.0 §10.1). */
const REQUIRED_SIGNED = [
  'op_endpoint',
  'return_to',
  'response_nonce',
  'assoc_handle',
  'claimed_id',
  'identity',
];
const NONCE_MAX_AGE_MS = 5 * 60 * 1000;
const NONCE_MAX_FUTURE_MS = 60 * 1000;

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export class SteamAuthError extends Error {
  constructor(readonly reason: string) {
    super(`Assertion Steam refusée : ${reason}`);
    this.name = 'SteamAuthError';
  }
}

/** URL de redirection vers Steam (checkid_setup). */
export function buildSteamLoginUrl(params: { returnTo: string; realm: string }): string {
  const url = new URL(STEAM_OPENID_ENDPOINT);
  url.searchParams.set('openid.ns', OPENID_NS);
  url.searchParams.set('openid.mode', 'checkid_setup');
  url.searchParams.set('openid.return_to', params.returnTo);
  url.searchParams.set('openid.realm', params.realm);
  url.searchParams.set('openid.identity', IDENTIFIER_SELECT);
  url.searchParams.set('openid.claimed_id', IDENTIFIER_SELECT);
  return url.toString();
}

/** Extrait l'horodatage d'un `response_nonce` (format 2005-05-15T17:11:51Z + suffixe). */
export function parseNonceTimestamp(nonce: string): number | null {
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)/.exec(nonce);
  if (!match?.[1]) return null;
  const time = Date.parse(match[1]);
  return Number.isNaN(time) ? null : time;
}

export interface VerifyOptions {
  /** Paramètres de la requête de retour (query string complète). */
  query: Record<string, unknown>;
  /** return_to exact envoyé à Steam pour cette tentative (incluant `state`). */
  expectedReturnTo: string;
  fetchImpl?: FetchLike;
  now?: number;
  timeoutMs?: number;
}

export interface VerifiedSteamAssertion {
  steamId64: string;
  nonce: string;
}

function readParams(query: Record<string, unknown>): Map<string, string> {
  const params = new Map<string, string>();
  for (const [key, value] of Object.entries(query)) {
    if (!key.startsWith('openid.')) continue;
    // Un paramètre répété (tableau) est ambigu : refus.
    if (typeof value !== 'string') throw new SteamAuthError(`paramètre ${key} invalide`);
    if (value.length > 2048) throw new SteamAuthError(`paramètre ${key} trop long`);
    params.set(key.slice('openid.'.length), value);
  }
  return params;
}

function sameReturnTo(received: string, expected: string): boolean {
  try {
    const a = new URL(received);
    const b = new URL(expected);
    if (a.origin !== b.origin || a.pathname !== b.pathname) return false;
    // Les paramètres attendus doivent être identiques ; aucun paramètre ajouté.
    const keysA = [...a.searchParams.keys()].sort();
    const keysB = [...b.searchParams.keys()].sort();
    if (keysA.join('&') !== keysB.join('&')) return false;
    return keysB.every((key) => a.searchParams.get(key) === b.searchParams.get(key));
  } catch {
    return false;
  }
}

/**
 * Vérifie une assertion positive renvoyée par Steam.
 *
 * Contrôles locaux (avant tout appel réseau) puis vérification directe auprès
 * de Steam. Le contrôle anti-rejeu du nonce (unicité) est réalisé par
 * l'appelant, qui dispose du stockage partagé (Redis).
 */
export async function verifySteamAssertion(
  options: VerifyOptions,
): Promise<VerifiedSteamAssertion> {
  const params = readParams(options.query);
  const get = (key: string) => params.get(key);

  if (get('ns') !== OPENID_NS) throw new SteamAuthError('espace de noms OpenID inattendu');
  if (get('mode') === 'cancel') throw new SteamAuthError('connexion annulée');
  if (get('mode') !== 'id_res') throw new SteamAuthError('mode OpenID inattendu');
  if (get('op_endpoint') !== STEAM_OPENID_ENDPOINT)
    throw new SteamAuthError('fournisseur inattendu');

  const returnTo = get('return_to');
  if (!returnTo || !sameReturnTo(returnTo, options.expectedReturnTo)) {
    throw new SteamAuthError('return_to inattendu');
  }

  const claimedId = get('claimed_id');
  const identity = get('identity');
  if (!claimedId || claimedId !== identity) throw new SteamAuthError('identité incohérente');
  const steamId64 = CLAIMED_ID_PATTERN.exec(claimedId)?.[1];
  if (!steamId64 || !isSteamId64(steamId64)) throw new SteamAuthError('SteamID64 invalide');

  const signed = (get('signed') ?? '').split(',').filter(Boolean);
  for (const field of REQUIRED_SIGNED) {
    if (!signed.includes(field)) throw new SteamAuthError(`champ ${field} non signé`);
  }
  if (!get('sig')) throw new SteamAuthError('signature absente');

  const nonce = get('response_nonce');
  const nonceTime = nonce ? parseNonceTimestamp(nonce) : null;
  const now = options.now ?? Date.now();
  if (!nonce || nonceTime === null) throw new SteamAuthError('nonce invalide');
  if (now - nonceTime > NONCE_MAX_AGE_MS || nonceTime - now > NONCE_MAX_FUTURE_MS) {
    throw new SteamAuthError('nonce expiré');
  }

  // Vérification directe (§11.4.2) : on renvoie exactement les paramètres reçus,
  // seul openid.mode change.
  const body = new URLSearchParams();
  for (const [key, value] of params) body.set(`openid.${key}`, value);
  body.set('openid.mode', 'check_authentication');

  const fetchImpl = options.fetchImpl ?? fetch;
  let text: string;
  try {
    const response = await fetchImpl(STEAM_OPENID_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'text/plain' },
      body: body.toString(),
      redirect: 'error',
      signal: AbortSignal.timeout(options.timeoutMs ?? 8000),
    });
    if (!response.ok) throw new SteamAuthError(`vérification Steam HTTP ${response.status}`);
    text = (await response.text()).slice(0, 4096);
  } catch (error) {
    if (error instanceof SteamAuthError) throw error;
    throw new SteamAuthError('vérification Steam indisponible');
  }

  const fields = new Map<string, string>();
  for (const line of text.split('\n')) {
    const index = line.indexOf(':');
    if (index > 0) fields.set(line.slice(0, index).trim(), line.slice(index + 1).trim());
  }
  if (fields.get('ns') !== OPENID_NS || fields.get('is_valid') !== 'true') {
    throw new SteamAuthError('signature rejetée par Steam');
  }

  return { steamId64, nonce };
}
