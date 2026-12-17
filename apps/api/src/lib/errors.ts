import type { ApiErrorCode } from '@pika-tactics/types';

const STATUS_BY_CODE: Record<ApiErrorCode, number> = {
  BAD_REQUEST: 400,
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  AUTH_FAILED: 401,
  FORBIDDEN: 403,
  ACCOUNT_BANNED: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  SERVICE_UNAVAILABLE: 503,
};

/** Erreur métier contrôlée : son message est destiné au client (jamais de détail interne). */
export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly statusCode: number;
  readonly details?: unknown;

  constructor(code: ApiErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.statusCode = STATUS_BY_CODE[code];
    this.details = details;
  }
}

export const notFound = (message = 'Ressource introuvable') => new ApiError('NOT_FOUND', message);
export const forbidden = (message = 'Action non autorisée') => new ApiError('FORBIDDEN', message);
export const unauthenticated = (message = 'Authentification requise') =>
  new ApiError('UNAUTHENTICATED', message);
export const conflict = (message: string, details?: unknown) =>
  new ApiError('CONFLICT', message, details);
