/**
 * Profil public Steam (pseudo et avatar), lu à chaque connexion.
 *
 * 1. Avec STEAM_WEB_API_KEY : ISteamUser/GetPlayerSummaries v2 (API officielle).
 *    La clé figure dans l'URL (exigence de l'API Steam) : l'URL n'est jamais
 *    journalisée et les erreurs renvoyées ne la contiennent pas.
 * 2. Sans clé, ou si l'API échoue : profil public de la communauté Steam
 *    (steamcommunity.com/profiles/<id>?xml=1), qui expose le pseudo et l'avatar
 *    même d'un profil privé. Format XML lu par extraction bornée de trois
 *    champs (aucun analyseur XML, donc aucune entité externe).
 *
 * Hôtes fixes, délai de 4 s, redirections refusées, réponse bornée. En cas
 * d'échec, l'utilisateur reste identifié par son SteamID64 et peut choisir un
 * pseudo dans Pika Tactics.
 */
import { z } from 'zod';
import type { FetchLike } from './steam-openid';

const summariesSchema = z.object({
  response: z.object({
    players: z.array(
      z.object({
        steamid: z.string(),
        personaname: z.string().max(256).optional(),
        avatarfull: z.string().max(512).optional(),
      }),
    ),
  }),
});

export interface SteamProfile {
  personaName: string | null;
  avatarUrl: string | null;
}

/** N'accepte que les avatars servis en HTTPS par le CDN Steam. */
export function sanitizeAvatarUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return null;
    if (url.hostname !== 'avatars.steamstatic.com' && !url.hostname.endsWith('.steamstatic.com')) {
      return null;
    }
    return url.toString().slice(0, 255);
  } catch {
    return null;
  }
}

function sanitizePersonaName(value: string | undefined): string | null {
  if (!value) return null;
  const cleaned = value
    .normalize('NFC')
    // Suppression volontaire des caractères de contrôle.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim();
  return cleaned ? cleaned.slice(0, 64) : null;
}

export async function fetchSteamProfile(
  steamId64: string,
  apiKey: string,
  fetchImpl: FetchLike = fetch,
): Promise<SteamProfile | null> {
  const url = new URL('https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/');
  url.searchParams.set('key', apiKey);
  url.searchParams.set('steamids', steamId64);
  try {
    const response = await fetchImpl(url.toString(), {
      method: 'GET',
      headers: { accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return null;
    const parsed = summariesSchema.safeParse(await response.json());
    if (!parsed.success) return null;
    const player = parsed.data.response.players.find((entry) => entry.steamid === steamId64);
    if (!player) return null;
    return {
      personaName: sanitizePersonaName(player.personaname),
      avatarUrl: sanitizeAvatarUrl(player.avatarfull),
    };
  } catch {
    return null;
  }
}

const COMMUNITY_MAX_BYTES = 256 * 1024;

const XML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

/** Contenu texte d'un élément XML simple (CDATA ou texte avec entités de base). */
function xmlField(xml: string, name: string): string | undefined {
  const match = new RegExp(`<${name}>([\\s\\S]{0,2048}?)</${name}>`).exec(xml);
  const raw = match?.[1]?.trim();
  if (raw === undefined) return undefined;
  const cdata = /^<!\[CDATA\[([\s\S]*)\]\]>$/.exec(raw);
  if (cdata) return cdata[1];
  return raw.replace(/&(amp|lt|gt|quot|apos);/g, (_, entity: string) => XML_ENTITIES[entity] ?? '');
}

/** Profil public de la communauté Steam, sans clé d'API. */
export async function fetchSteamCommunityProfile(
  steamId64: string,
  fetchImpl: FetchLike = fetch,
): Promise<SteamProfile | null> {
  if (!/^\d{17}$/.test(steamId64)) return null;
  try {
    const response = await fetchImpl(`https://steamcommunity.com/profiles/${steamId64}/?xml=1`, {
      method: 'GET',
      headers: { accept: 'text/xml' },
      redirect: 'error',
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return null;
    const declared = Number(response.headers.get('content-length') ?? '0');
    if (declared > COMMUNITY_MAX_BYTES) return null;
    const xml = (await response.text()).slice(0, COMMUNITY_MAX_BYTES);
    // Profil inexistant ou page d'erreur : pas de SteamID correspondant.
    if (xmlField(xml, 'steamID64') !== steamId64) return null;
    const profile = {
      personaName: sanitizePersonaName(xmlField(xml, 'steamID')),
      avatarUrl: sanitizeAvatarUrl(xmlField(xml, 'avatarFull')),
    };
    return profile.personaName || profile.avatarUrl ? profile : null;
  } catch {
    return null;
  }
}

/** API officielle si une clé est configurée, sinon (ou en cas d'échec) profil public. */
export async function loadSteamProfile(
  steamId64: string,
  apiKey: string | undefined,
  fetchImpl: FetchLike = fetch,
): Promise<SteamProfile | null> {
  if (apiKey) {
    const official = await fetchSteamProfile(steamId64, apiKey, fetchImpl);
    if (official) return official;
  }
  return fetchSteamCommunityProfile(steamId64, fetchImpl);
}
