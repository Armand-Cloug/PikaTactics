import { enterLocale } from '@/i18n/locale';
import type { ReactNode } from 'react';
import { AppShell } from '@/components/layout/app-shell';
import { redirect } from '@/i18n/navigation';
import { getCurrentUser } from '@/lib/api-server';
import { serverConfig } from '@/lib/config';

/**
 * Espace connecté. La vérification de session est faite ici côté serveur à
 * chaque requête ; l'API reste l'autorité pour chaque donnée et action.
 */
export default async function AppLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const locale = await enterLocale(params);
  const user = await getCurrentUser();
  if (!user) {
    return redirect({ href: '/login', locale });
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
