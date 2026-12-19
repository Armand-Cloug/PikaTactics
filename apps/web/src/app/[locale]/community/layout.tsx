import type { ReactNode } from 'react';
import { AppShell } from '@/components/layout/app-shell';
import { PublicFooter } from '@/components/layout/public-footer';
import { PublicHeader } from '@/components/layout/public-header';
import { enterLocale } from '@/i18n/locale';
import { getCurrentUser } from '@/lib/api-server';
import { serverConfig } from '@/lib/config';

/**
 * Community Hub : lisible sans compte (catalogue public et liens de partage).
 * Connecté : coque habituelle ; visiteur : en-tête public. L'API reste
 * l'autorité pour chaque donnée (jamais de contenu privé ici).
 */
export default async function CommunityLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  await enterLocale(params);
  const user = await getCurrentUser().catch(() => null);
  if (!user) {
    return (
      <div className="flex min-h-dvh flex-col">
        <PublicHeader user={null} />
        <main id="main" className="flex-1">
          {children}
        </main>
        <PublicFooter version={serverConfig.appVersion} />
      </div>
    );
  }
  return (
    <div data-reduced-motion={user.preferences.reducedMotion ? 'true' : undefined}>
      <AppShell
        user={{
          name: user.name,
          avatarUrl: user.avatarUrl,
          steamId64: user.steamId64,
          permissions: user.permissions,
        }}
        version={serverConfig.appVersion}
      >
        {children}
      </AppShell>
    </div>
  );
}
