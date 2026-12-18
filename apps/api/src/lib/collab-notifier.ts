import type { FastifyBaseLogger } from 'fastify';

/**
 * Avertit le service collaboratif qu'une décision d'accès a pu changer
 * (membre retiré, rôle modifié, stratégie supprimée ou remplacée, session
 * révoquée…). Le service revérifie alors immédiatement les connexions
 * concernées auprès de l'API, seule autorité (ADR 0016).
 *
 * Best effort : sans réponse, la revérification périodique du service prend
 * le relais. N'échoue jamais la requête de l'utilisateur.
 */
export interface CollabNotifier {
  /** `prefix` : documents concernés (`strategy:<id>:`) ; absent = tous. */
  revalidate(prefix?: string): void;
}

export const strategyDocumentPrefix = (strategyId: string) => `strategy:${strategyId}:`;

export function createCollabNotifier(options: {
  url: string | undefined;
  token: string;
  logger: FastifyBaseLogger;
}): CollabNotifier {
  const { url, token, logger } = options;
  return {
    revalidate(prefix) {
      if (!url) return;
      void fetch(new URL('/internal/revalidate', url), {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify(prefix ? { documentPrefix: prefix } : {}),
        signal: AbortSignal.timeout(2000),
      })
        .then((response) => {
          if (!response.ok)
            logger.warn({ status: response.status }, 'collab : revalidation refusée');
        })
        .catch(() => logger.warn('collab : service injoignable pour la revalidation'));
    },
  };
}
