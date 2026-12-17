import { DEFAULT_LOCALE, LOCALES } from '@pika-tactics/types';
import { defineRouting } from 'next-intl/routing';

export const routing = defineRouting({
  locales: LOCALES,
  defaultLocale: DEFAULT_LOCALE,
  // Préfixe toujours présent : URL partageables sans ambiguïté de langue.
  localePrefix: 'always',
});
