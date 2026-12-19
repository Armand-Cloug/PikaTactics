import { z } from 'zod';

/**
 * Fuseaux horaires (v0.8). Les dates sont stockées en UTC ; l'utilisateur
 * saisit et lit une heure « murale » dans son fuseau (préférence), quel que
 * soit le fuseau de son navigateur. Conversion par Intl, sans dépendance.
 */

export const DEFAULT_TIME_ZONE = 'Europe/Paris';

const TIME_ZONE_PATTERN = /^(?:UTC|[A-Za-z]+(?:\/[A-Za-z0-9_+-]+){1,2})$/;

export function isTimeZone(value: string): boolean {
  if (!TIME_ZONE_PATTERN.test(value)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const timeZoneSchema = z
  .string()
  .max(64)
  .refine(isTimeZone, { message: 'Fuseau horaire inconnu' });

/** Heure murale saisie dans un champ `datetime-local` : AAAA-MM-JJTHH:MM. */
export const wallTimeSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'Date et heure attendues (AAAA-MM-JJTHH:MM)');

interface WallParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

function partsIn(date: Date, timeZone: string): WallParts & { second: number } {
  const values: Record<string, number> = {};
  for (const part of formatterFor(timeZone).formatToParts(date)) {
    if (part.type !== 'literal') values[part.type] = Number(part.value);
  }
  return {
    year: values.year ?? 0,
    month: values.month ?? 1,
    day: values.day ?? 1,
    hour: values.hour ?? 0,
    minute: values.minute ?? 0,
    second: values.second ?? 0,
  };
}

/** Décalage du fuseau à cet instant, en millisecondes (heure murale − UTC). */
export function timeZoneOffset(date: Date, timeZone: string): number {
  const parts = partsIn(date, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

function parseWall(value: string): WallParts | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [year, month, day, hour, minute] = match.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
  ];
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCMonth() !== month - 1) return null;
  return { year, month, day, hour, minute };
}

/**
 * Heure murale dans `timeZone` → instant UTC. Heure inexistante (passage à
 * l'heure d'été) : décalée après le saut ; heure ambiguë (retour à l'heure
 * d'hiver) : première occurrence. `null` si la saisie est invalide.
 */
export function wallTimeToUtc(value: string, timeZone: string): Date | null {
  const wall = parseWall(value);
  if (!wall || !isTimeZone(timeZone)) return null;
  const naive = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute);
  // Deux passes : le décalage dépend de l'instant cherché.
  const first = naive - timeZoneOffset(new Date(naive), timeZone);
  const second = naive - timeZoneOffset(new Date(first), timeZone);
  const candidates = [...new Set([first, second, first - 3_600_000, second - 3_600_000])].filter(
    (instant) => utcToWallTime(new Date(instant), timeZone) === value,
  );
  // Heure ambiguë : la plus tôt ; heure inexistante (saut) : l'instant après le saut.
  if (candidates.length > 0) return new Date(Math.min(...candidates));
  return new Date(Math.max(first, second));
}

/** Instant → heure murale AAAA-MM-JJTHH:MM dans `timeZone`. */
export function utcToWallTime(date: Date, timeZone: string): string {
  const parts = partsIn(date, timeZone);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}`;
}

/** Date murale (AAAA-MM-JJ) d'un instant dans `timeZone`. */
export function utcToWallDate(date: Date, timeZone: string): string {
  return utcToWallTime(date, timeZone).slice(0, 10);
}

/** Bornes UTC d'un mois mural (AAAA-MM) dans `timeZone` : [début, fin[. */
export function monthRange(month: string, timeZone: string): { from: Date; to: Date } | null {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return null;
  const year = Number(match[1]);
  const index = Number(match[2]);
  if (index < 1 || index > 12) return null;
  const next = index === 12 ? `${year + 1}-01` : `${year}-${String(index + 1).padStart(2, '0')}`;
  const from = wallTimeToUtc(`${month}-01T00:00`, timeZone);
  const to = wallTimeToUtc(`${next}-01T00:00`, timeZone);
  return from && to ? { from, to } : null;
}

export const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mois attendu (AAAA-MM)');
