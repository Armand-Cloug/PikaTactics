import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { ModerationConsole } from '@/features/admin/moderation-console';
import { enterLocale } from '@/i18n/locale';
import { apiServerFetch, getCurrentUser } from '@/lib/api-server';
import type { HiddenPublication, ModerationReport, ModerationSummary } from '@/lib/api-types';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('admin.tabs');
  return { title: t('moderation') };
}

export default async function ModerationPage({ params }: { params: Promise<{ locale: string }> }) {
  await enterLocale(params);
  const user = await getCurrentUser();
  if (!user?.permissions.includes('moderation.reports.manage')) notFound();
  const [summary, reports, hidden] = await Promise.all([
    apiServerFetch<ModerationSummary>('/api/v1/admin/moderation/summary'),
    apiServerFetch<{ reports: ModerationReport[]; total: number; page: number; pageSize: number }>(
      '/api/v1/admin/moderation/reports?status=OPEN',
    ),
    user.permissions.includes('moderation.content.manage')
      ? apiServerFetch<{ publications: HiddenPublication[]; total: number }>(
          '/api/v1/admin/moderation/publications',
        )
      : Promise.resolve({ publications: [], total: 0 }),
  ]);
  return (
    <ModerationConsole
      summary={summary}
      initialReports={reports}
      hidden={hidden.publications}
      canModerateContent={user.permissions.includes('moderation.content.manage')}
    />
  );
}
