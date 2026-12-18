import { Panel } from '@pika-tactics/ui';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PublicFooter } from '@/components/layout/public-footer';
import { PublicHeader } from '@/components/layout/public-header';
import { InviteAccept } from '@/features/teams/invite-accept';
import { enterLocale } from '@/i18n/locale';
import { getCurrentUser } from '@/lib/api-server';
import { serverConfig } from '@/lib/config';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('invite');
  // Le jeton (fragment d'URL) n'est jamais transmis au serveur ni indexé.
  return { title: t('title'), robots: { index: false, follow: false } };
}

/**
 * Invitation d'équipe. Le jeton est dans le fragment (`/invite#…`) : lu par le
 * navigateur seulement, puis envoyé dans le corps d'une requête POST.
 */
export default async function InvitePage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await enterLocale(params);
  const user = await getCurrentUser().catch(() => null);
  return (
    <div className="flex min-h-dvh flex-col">
      <PublicHeader user={user} />
      <main id="main" className="tactical-grid flex flex-1 items-center justify-center px-4 py-12">
        <Panel bevel className="w-full max-w-md">
          <div className="p-6 sm:p-8">
            <InviteAccept
              authenticated={user !== null}
              loginHref={`/api/v1/auth/steam/login?returnTo=${encodeURIComponent(`/${locale}/invite`)}`}
            />
          </div>
        </Panel>
      </main>
      <PublicFooter version={serverConfig.appVersion} />
    </div>
  );
}
