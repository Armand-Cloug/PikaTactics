import { Badge, Button, Panel } from '@pika-tactics/ui';
import { ArrowRight, Check, Clock3 } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { enterLocale } from '@/i18n/locale';
import { PublicFooter } from '@/components/layout/public-footer';
import { PublicHeader } from '@/components/layout/public-header';
import { Link } from '@/i18n/navigation';
import { getCurrentUser } from '@/lib/api-server';
import { serverConfig } from '@/lib/config';

const ROADMAP = [
  { key: 'teams', version: 'v0.1', available: true },
  { key: 'tacticalBoard', version: 'v0.2', available: true },
  { key: 'playbook', version: 'v0.2', available: true },
  { key: 'utilityLab', version: 'v0.5', available: true },
  { key: 'economy', version: 'v0.6', available: true },
  { key: 'analytics', version: 'v0.7', available: true },
  { key: 'training', version: 'v0.8', available: true },
  { key: 'community', version: 'v0.9', available: true },
  { key: 'academy', version: 'v0.9', available: true },
] as const;

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  await enterLocale(params);
  const t = await getTranslations('home');
  const user = await getCurrentUser().catch(() => null);

  return (
    <div className="flex min-h-dvh flex-col">
      <PublicHeader user={user} />
      <main id="main" className="flex-1">
        <section className="tactical-grid relative overflow-hidden border-b border-line">
          <div className="mx-auto grid max-w-7xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[1.2fr_1fr] lg:px-8 lg:py-24">
            <div className="max-w-2xl">
              <p className="eyebrow mb-4 flex items-center gap-3 before:h-0.5 before:w-7 before:bg-accent">
                {t('eyebrow')}
              </p>
              <h1 className="font-display text-5xl font-extrabold uppercase leading-[0.92] tracking-wide text-fg sm:text-6xl lg:text-7xl">
                {t('title')}
              </h1>
              <p className="mt-6 max-w-xl text-base leading-relaxed text-fg-2 sm:text-lg">
                {t('lead')}
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                {user ? (
                  <Button asChild variant="primary" size="lg">
                    <Link href="/dashboard">
                      {t('ctaDashboard')}
                      <ArrowRight aria-hidden />
                    </Link>
                  </Button>
                ) : (
                  <Button asChild variant="primary" size="lg">
                    <Link href="/login">
                      {t('cta')}
                      <ArrowRight aria-hidden />
                    </Link>
                  </Button>
                )}
              </div>
              <p className="mt-4 max-w-md text-xs text-fg-3">{t('freeNote')}</p>
            </div>

            <Panel bevel className="self-start">
              <div className="border-b border-line px-5 py-4">
                <h2 className="font-display text-lg font-bold uppercase tracking-wide">
                  {t('statusTitle')}
                </h2>
                <p className="mt-1 text-xs text-fg-2">
                  {t('statusLead', { version: serverConfig.appVersion })}
                </p>
              </div>
              <ul className="divide-y divide-line/70">
                {ROADMAP.map((item) => (
                  <li key={item.key} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                    {item.available ? (
                      <Check className="size-4 shrink-0 text-success" aria-hidden />
                    ) : (
                      <Clock3 className="size-4 shrink-0 text-fg-3" aria-hidden />
                    )}
                    <span className={item.available ? 'text-fg' : 'text-fg-2'}>
                      {t(`modules.${item.key}`)}
                    </span>
                    <span className="ml-auto flex items-center gap-2">
                      <span className="font-mono text-[0.6875rem] text-fg-3">{item.version}</span>
                      <Badge tone={item.available ? 'success' : 'neutral'}>
                        {item.available ? t('available') : t('planned')}
                      </Badge>
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
        </section>

        <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
          <h2 className="eyebrow mb-5">{t('principlesTitle')}</h2>
          <div className="grid gap-4 md:grid-cols-3">
            {(['offline', 'private', 'data'] as const).map((key, index) => (
              <div key={key} className="border-l-2 border-line-strong pl-4">
                <span className="font-display text-sm font-bold text-accent">0{index + 1}</span>
                <p className="mt-1 text-sm leading-relaxed text-fg-2">{t(`principles.${key}`)}</p>
              </div>
            ))}
          </div>
        </section>
      </main>
      <PublicFooter version={serverConfig.appVersion} />
    </div>
  );
}
