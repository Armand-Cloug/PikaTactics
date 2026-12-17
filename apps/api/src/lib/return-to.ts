import { LOCALES } from '@pika-tactics/types';

/**
 * Valide une destination de retour après connexion : chemin relatif local
 * uniquement (prévention des redirections ouvertes).
 */
export function sanitizeReturnTo(value: unknown, fallback = '/'): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 512) return fallback;
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return fallback;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001F\u007F]/.test(value)) return fallback;
  try {
    const url = new URL(value, 'http://pika.invalid');
    if (url.origin !== 'http://pika.invalid') return fallback;
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/collab')) return fallback;
    return `${url.pathname}${url.search}`;
  } catch {
    return fallback;
  }
}

export function localeFromPath(path: string): (typeof LOCALES)[number] | undefined {
  const segment = path.split('/')[1];
  return LOCALES.find((locale) => locale === segment);
}
