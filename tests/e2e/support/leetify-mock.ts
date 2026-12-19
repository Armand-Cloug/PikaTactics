import { createServer, type Server } from 'node:http';
import {
  fictiveMatch,
  fictiveMatches,
  fictivePlayerStats,
  fictiveProfile,
} from '../../fixtures/leetify-fictive';

/**
 * API Leetify SIMULÉE pour les E2E (127.0.0.1 uniquement), avec les données
 * fictives de tests/fixtures. Seuls les SteamID E2E 7656119890000007x ont
 * un profil (et les deux comptes de la revue visuelle) ; tous les autres
 * reçoivent 404 (aucune donnée Leetify).
 */
export const LEETIFY_MOCK_KEY = 'e2e-leetify-key-fictive';
export const LEETIFY_MOCK_PORT = Number(process.env.LEETIFY_MOCK_PORT ?? 4555);
/** Comptes E2E avec profil fictif : Analytics (7x) et revue visuelle (11, 12). */
const FICTIVE_IDS = /^765611989000000(1[12]|7\d)$/;

const nameOf = (steamId: string) => `Joueur fictif ${steamId.slice(-2)}`;

export function startLeetifyMock(port = LEETIFY_MOCK_PORT): Promise<Server> {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    if (request.headers.authorization !== `Bearer ${LEETIFY_MOCK_KEY}`)
      return send(401, { message: 'invalid key' });
    if (url.pathname === '/api-key/validate') return send(200, { valid: true });
    const steamId = url.searchParams.get('steam64_id') ?? '';
    if (url.pathname === '/v3/profile' || url.pathname === '/v3/profile/matches') {
      if (!FICTIVE_IDS.test(steamId)) return send(404, { message: 'not found' });
      return send(
        200,
        url.pathname === '/v3/profile'
          ? fictiveProfile(steamId, nameOf(steamId))
          : fictiveMatches(steamId, nameOf(steamId)),
      );
    }
    const match = /^\/v2\/matches\/fff00000-0000-4000-8000-0000000000(\d{2})$/.exec(url.pathname);
    if (match) {
      const index = Number(match[1]);
      const detail = fictiveMatch(index, '76561198900000071', nameOf('76561198900000071'));
      // Le compte de la revue visuelle figure aussi dans l'équipe du joueur suivi.
      detail.stats.push(fictivePlayerStats('76561198900000011', nameOf('76561198900000011'), 2, 2));
      return send(200, detail);
    }
    return send(404, { message: 'not found' });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}
