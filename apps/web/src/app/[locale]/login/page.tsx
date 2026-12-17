import { Button, Callout, Panel } from '@pika-tactics/ui';
import { LogIn, ShieldCheck } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { enterLocale } from '@/i18n/locale';
import { PublicFooter } from '@/components/layout/public-footer';
import { PublicHeader } from '@/components/layout/public-header';
import { Link, redirect } from '@/i18n/navigation';
import { getCurrentUser } from '@/lib/api-server';
import { serverConfig } from '@/lib/config';

const LOGIN_ERRORS = ['state', 'steam', 'cancelled', 'banned'] as const;
type LoginError = (typeof LOGIN_ERRORS)[number];

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('login');
  return { title: t('title') };
}

export default async function LoginPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ error?: string; returnTo?: string }>;
}) {
  const locale = await enterLocale(params);
  const { error, returnTo } = await searchParams;
  const user = await getCurrentUser().catch(() => null);
  if (user) redirect({ href: '/dashboard', locale });

  const t = await getTranslations('login');
  const knownError = LOGIN_ERRORS.includes(error as LoginError) ? (error as LoginError) : null;
  // La validation de returnTo est faite par l'API (chemins locaux uniquement).
  const target =
    typeof returnTo === 'string' && returnTo.startsWith(`/${locale}/`)
      ? returnTo
      : `/${locale}/dashboard`;
  const loginHref = `/api/v1/auth/steam/login?returnTo=${encodeURIComponent(target)}`;

  return (
    <div className="flex min-h-dvh flex-col">
      <PublicHeader user={null} />
      <main id="main" className="tactical-grid flex flex-1 items-center justify-center px-4 py-12">
        <Panel bevel className="w-full max-w-md">
          <div className="space-y-5 p-6 sm:p-8">
            <div>
              <p className="eyebrow mb-2">Steam OpenID</p>
              <h1 className="font-display text-4xl font-extrabold uppercase tracking-wide">
                {t('title')}
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-fg-2">{t('lead')}</p>
            </div>
            {knownError ? (
              <Callout tone={knownError === 'cancelled' ? 'info' : 'danger'} role="alert">
                {t(`errors.${knownError}`)}
              </Callout>
            ) : null}
            {/* Navigation de premier niveau vers l'API : redirection 303 vers Steam. */}
            <Button asChild variant="primary" size="lg" className="w-full">
              <a href={loginHref}>
                <LogIn aria-hidden />
                {t('button')}
              </a>
            </Button>
            <ul className="space-y-2 text-xs leading-relaxed text-fg-2">
              <li className="flex gap-2">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden />
                {t('never')}
              </li>
              <li className="flex gap-2">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden />
                {t('whatWeGet')}
              </li>
            </ul>
            <Link
              href="/privacy"
              className="inline-block text-xs text-accent underline-offset-4 hover:underline"
            >
              {t('privacyLink')}
            </Link>
          </div>
        </Panel>
      </main>
      <PublicFooter version={serverConfig.appVersion} />
    </div>
  );
}
