import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { LeetifyAttribution, ViewOnLeetify } from '@/features/analytics/attribution';
import { leetifyProfileUrl } from '@/features/analytics/leetify-links';
import { ProfileOverview } from '@/features/analytics/profile-overview';
import { RefreshButton } from '@/features/analytics/refresh-button';
import { SharingNotice } from '@/features/analytics/sharing-notice';
import { AnalyticsStateView } from '@/features/analytics/states';
import { enterLocale } from '@/i18n/locale';
import { loadAnalytics, loadAnalyticsStatus, loadMapNames } from '@/lib/analytics-server';
import { getCurrentUser } from '@/lib/api-server';
import type { AnalyticsProfileResponse } from '@/lib/api-types';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('nav.modules');
  return { title: t('analytics') };
}

export default async function AnalyticsPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await enterLocale(params);
  const [t, user, status, state, mapNames] = await Promise.all([
    getTranslations('analytics'),
    getCurrentUser(),
    loadAnalyticsStatus(),
    loadAnalytics<AnalyticsProfileResponse>('/api/v1/analytics/players/me'),
    loadMapNames(locale),
  ]);
  if (!user) return null;
  const isAdmin = user.permissions.includes('admin.integrations.manage');

  return (
    <PageContainer>
      <PageHeader
        eyebrow={t('eyebrow')}
        title={t('title')}
        lead={
          state.state === 'ok' && state.data.profile.name
            ? t('leadNamed', { name: state.data.profile.name })
            : t('lead')
        }
        actions={
          state.state === 'ok' ? (
            <>
              <ViewOnLeetify href={leetifyProfileUrl(state.data.profile.steam64_id)} />
              <RefreshButton />
            </>
          ) : null
        }
      />
      {status.configured ? <SharingNotice enabled={status.shareWithTeams} /> : null}
      {state.state === 'ok' ? (
        <>
          <ProfileOverview data={state.data} mapNames={mapNames} player="me" />
          <LeetifyAttribution source={state.data.source} />
        </>
      ) : (
        <AnalyticsStateView state={state} isAdmin={isAdmin} />
      )}
    </PageContainer>
  );
}
