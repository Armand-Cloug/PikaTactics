import { DEFAULT_TIME_ZONE } from '@pika-tactics/validation';
import { hasLocale } from 'next-intl';
import { getRequestConfig } from 'next-intl/server';
import { getCurrentUser } from '@/lib/api-server';
import { routing } from './routing';

/** Fuseau d'affichage : préférence de l'utilisateur connecté, sinon Europe/Paris. */
async function preferredTimeZone(): Promise<string> {
  try {
    return (await getCurrentUser())?.preferences.timeZone ?? DEFAULT_TIME_ZONE;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
  return {
    locale,
    messages: (await import(`../../messages/${locale}.json`)).default,
    timeZone: await preferredTimeZone(),
  };
});
