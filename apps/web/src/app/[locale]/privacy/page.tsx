import { Callout } from '@pika-tactics/ui';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { enterLocale } from '@/i18n/locale';
import { PublicFooter } from '@/components/layout/public-footer';
import { PublicHeader } from '@/components/layout/public-header';
import { getCurrentUser } from '@/lib/api-server';
import { serverConfig } from '@/lib/config';

const SECTIONS = [
  'data',
  'purposes',
  'training',
  'community',
  'academy',
  'leetify',
  'notCollected',
  'retention',
  'rights',
] as const;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('privacy');
  return { title: t('title') };
}

export default async function PrivacyPage({ params }: { params: Promise<{ locale: string }> }) {
  await enterLocale(params);
  const t = await getTranslations('privacy');
  const user = await getCurrentUser().catch(() => null);
  return (
    <div className="flex min-h-dvh flex-col">
      <PublicHeader user={user} />
      <main id="main" className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 py-10 sm:px-6">
        <h1 className="font-display text-4xl font-extrabold uppercase tracking-wide">
          {t('title')}
        </h1>
        <Callout tone="warning">{t('draftWarning')}</Callout>
        {SECTIONS.map((key) => (
          <section key={key} className="space-y-1.5">
            <h2 className="font-display text-xl font-bold uppercase tracking-wide">
              {t(`sections.${key}.title`)}
            </h2>
            <p className="text-sm leading-relaxed text-fg-2">{t(`sections.${key}.body`)}</p>
          </section>
        ))}
      </main>
      <PublicFooter version={serverConfig.appVersion} />
    </div>
  );
}
