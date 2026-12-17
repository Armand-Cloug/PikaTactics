import { getTranslations } from 'next-intl/server';
import { enterLocale } from '@/i18n/locale';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { AdminTabs } from '@/features/admin/admin-tabs';
import { getCurrentUser } from '@/lib/api-server';

/**
 * Administration : invisible (404) pour qui n'a pas `admin.access`.
 * Chaque appel API revérifie la permission précise côté serveur.
 */
export default async function AdminLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  await enterLocale(params);
  const user = await getCurrentUser();
  if (!user?.permissions.includes('admin.access')) notFound();
  const t = await getTranslations('admin');
  return (
    <PageContainer>
      <PageHeader eyebrow={t('eyebrow')} title={t('title')} lead={t('lead')} />
      <AdminTabs permissions={user.permissions} />
      {children}
    </PageContainer>
  );
}
