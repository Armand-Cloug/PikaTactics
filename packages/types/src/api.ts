/** Codes d'erreur stables renvoyés par l'API (traduits côté interface). */
export const API_ERROR_CODES = [
  'BAD_REQUEST',
  'VALIDATION_FAILED',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'PAYLOAD_TOO_LARGE',
  'ACCOUNT_BANNED',
  'AUTH_FAILED',
  'SERVICE_UNAVAILABLE',
  'INTERNAL_ERROR',
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export interface ApiErrorBody {
  error: {
    code: ApiErrorCode;
    message: string;
    requestId?: string;
    details?: unknown;
  };
}

/** En-tête exigé sur toute requête mutante (défense CSRF complémentaire). */
export const CSRF_HEADER = 'x-pika-csrf';
export const SESSION_COOKIE = 'pika_session';
/** Nom du cookie en HTTPS (préfixe __Host- : Secure, Path=/, sans Domain). */
export const SECURE_SESSION_COOKIE = '__Host-pika_session';
