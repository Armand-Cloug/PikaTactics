/**
 * Profil public Steam (nom et avatar) via ISteamUser/GetPlayerSummaries v2.
 * Optionnel : sans STEAM_WEB_API_KEY, l'utilisateur est identifié par son
 * SteamID64 et peut choisir un pseudo dans Pika Tactics.
 *
 * La clé figure dans l'URL (exigence de l'API Steam) : l'URL n'est jamais
 * journalisée et les erreurs renvoyées ne la contiennent pas.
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
