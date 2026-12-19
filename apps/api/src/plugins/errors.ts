import type { ApiErrorBody, ApiErrorCode } from '@pika-tactics/types';
import type { FastifyError, FastifyInstance } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  isResponseSerializationError,
} from 'fastify-type-provider-zod';
import { ApiError } from '../lib/errors';

function body(
  code: ApiErrorCode,
  message: string,
  requestId: string,
  details?: unknown,
): ApiErrorBody {
  return { error: { code, message, requestId, ...(details === undefined ? {} : { details }) } };
}

/**
 * Format d'erreur unique. Les erreurs inattendues sont journalisées côté
 * serveur avec l'identifiant de requête, mais leur détail n'est jamais
 * renvoyé au client.
 */
export function registerErrorHandling(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError | ApiError, request, reply) => {
    if (error instanceof ApiError) {
      const retryAfter = (error.details as { retryAfterSeconds?: unknown } | undefined)
        ?.retryAfterSeconds;
      if (typeof retryAfter === 'number' && retryAfter > 0)
        reply.header('retry-after', String(Math.ceil(retryAfter)));
      return reply
        .status(error.statusCode)
        .send(body(error.code, error.message, request.id, error.details));
    }
    if (hasZodFastifySchemaValidationErrors(error)) {
      const issues = error.validation.map((issue) => ({
        path: issue.instancePath,
        message: issue.message,
      }));
      return reply
        .status(400)
        .send(body('VALIDATION_FAILED', 'Requête invalide', request.id, { issues }));
    }
    if (isResponseSerializationError(error)) {
      request.log.error(
        { err: error, issues: error.cause.issues },
        'réponse non conforme au schéma',
      );
      return reply.status(500).send(body('INTERNAL_ERROR', 'Erreur interne', request.id));
    }
    const statusCode = (error as FastifyError).statusCode ?? 500;
    if (statusCode === 429) {
      return reply
        .status(429)
        .send(body('RATE_LIMITED', 'Trop de requêtes, réessayez plus tard.', request.id));
    }
    if (statusCode === 413 || (error as FastifyError).code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
      return reply
        .status(413)
        .send(body('PAYLOAD_TOO_LARGE', 'Requête trop volumineuse', request.id));
    }
    if (statusCode >= 400 && statusCode < 500) {
      return reply.status(statusCode).send(body('BAD_REQUEST', 'Requête invalide', request.id));
    }
    request.log.error({ err: error }, 'erreur non gérée');
    return reply.status(500).send(body('INTERNAL_ERROR', 'Erreur interne', request.id));
  });

  app.setNotFoundHandler((request, reply) => {
    reply.status(404).send(body('NOT_FOUND', 'Ressource introuvable', request.id));
  });
}
