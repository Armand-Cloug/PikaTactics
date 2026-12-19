import type {
  Availability,
  MatchStatus,
  TrainingItemStatus,
  TrainingStatus,
} from '@pika-tactics/validation';
import { wallTimeToUtc, utcToWallTime } from '@pika-tactics/validation';
import { ApiClientError } from '@/lib/api-client';

type Tone = 'neutral' | 'accent' | 'success' | 'danger' | 'violet';

export const AVAILABILITY_TONE: Record<Availability, Tone> = {
  UNKNOWN: 'neutral',
  AVAILABLE: 'success',
  MAYBE: 'accent',
  UNAVAILABLE: 'danger',
};

export const TRAINING_STATUS_TONE: Record<TrainingStatus, Tone> = {
  PLANNED: 'accent',
  DONE: 'success',
  CANCELLED: 'danger',
};

export const MATCH_STATUS_TONE: Record<MatchStatus, Tone> = {
  SCHEDULED: 'accent',
  PLAYED: 'success',
  CANCELLED: 'danger',
};

export const ITEM_STATUS_TONE: Record<TrainingItemStatus, Tone> = {
  TODO: 'neutral',
  DONE: 'success',
  SKIPPED: 'violet',
};

/** Valeur d'un <input type="datetime-local"> pour un instant, dans le fuseau d'affichage. */
export function toWallInput(iso: string, timeZone: string): string {
  return utcToWallTime(new Date(iso), timeZone);
}

/** Instant ISO d'une heure murale saisie ; null si invalide. */
export function fromWallInput(value: string, timeZone: string): string | null {
  return wallTimeToUtc(value, timeZone)?.toISOString() ?? null;
}

/** Raison métier d'une erreur API (`details.reason`). */
export function errorReason(caught: unknown): string | null {
  if (!(caught instanceof ApiClientError)) return null;
  const details = caught.payload?.details;
  if (details && typeof details === 'object' && 'reason' in details) {
    const reason = (details as { reason: unknown }).reason;
    return typeof reason === 'string' ? reason : null;
  }
  return null;
}

/** Texte saisi → valeur API (chaîne vide = null). */
export function textOrNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}
