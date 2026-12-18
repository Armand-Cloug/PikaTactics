import type { ReactNode } from 'react';
import { enterLocale } from '@/i18n/locale';
import { redirect } from '@/i18n/navigation';
import { getCurrentUser } from '@/lib/api-server';

/**
 * Pages de présentation (Briefing) : même contrôle de session que l'espace
 * connecté, sans menu latéral, pour occuper tout l'écran. L'API reste
 * l'autorité pour chaque donnée.
 */
export default async function PresentLayout({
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
    <div data-reduced-motion={user.preferences.reducedMotion ? 'true' : undefined}>{children}</div>
  );
}
