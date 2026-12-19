import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { LeetifyAdminPanel } from '@/features/admin/leetify/leetify-admin';
import { enterLocale } from '@/i18n/locale';
import { apiServerFetch, getCurrentUser } from '@/lib/api-server';
import type { LeetifyAdminStatus } from '@/lib/api-types';

export default async function AdminLeetifyPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  await enterLocale(params);
  const user = await getCurrentUser();
  if (!user?.permissions.includes('admin.integrations.manage')) notFound();
  const [t, status] = await Promise.all([
    getTranslations('adminLeetify'),
    apiServerFetch<LeetifyAdminStatus>('/api/v1/admin/leetify'),
  ]);
  return (
    <div className="space-y-4">
      <div className="max-w-3xl">
        <h2 className="font-display text-2xl font-bold uppercase tracking-wide">{t('title')}</h2>
        <p className="mt-1 text-sm text-fg-2">{t('lead')}</p>
      </div>
      <LeetifyAdminPanel initial={status} />
    </div>
  );
}
