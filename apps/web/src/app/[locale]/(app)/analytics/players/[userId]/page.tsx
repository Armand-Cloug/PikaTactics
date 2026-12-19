import { Avatar } from '@pika-tactics/ui';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { LeetifyAttribution, ViewOnLeetify } from '@/features/analytics/attribution';
import { CompareTable } from '@/features/analytics/compare-table';
import { leetifyProfileUrl } from '@/features/analytics/leetify-links';
import { ProfileOverview } from '@/features/analytics/profile-overview';
import { AnalyticsStateView } from '@/features/analytics/states';
import { enterLocale } from '@/i18n/locale';
import { redirect } from '@/i18n/navigation';
import { loadAnalytics, loadMapNames, playerParam } from '@/lib/analytics-server';
import type { AnalyticsProfileResponse } from '@/lib/api-types';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('nav.modules');
  return { title: t('analytics') };
}

export default async function PlayerAnalyticsPage({
  params,
}: {
  params: Promise<{ locale: string; userId: string }>;
}) {
  const locale = await enterLocale(params);
  const { userId } = await params;
  const player = playerParam(userId);
  if (player === 'me') return redirect({ href: '/analytics', locale });
  const [t, state, mine, mapNames] = await Promise.all([
    getTranslations('analytics'),
    loadAnalytics<AnalyticsProfileResponse>(`/api/v1/analytics/players/${player}`),
    loadAnalytics<AnalyticsProfileResponse>('/api/v1/analytics/players/me'),
    loadMapNames(locale),
  ]);
  if (state.state === 'ok' && state.data.subject.self)
    return redirect({ href: '/analytics', locale });

  return (
    <PageContainer>
      <PageHeader
        eyebrow={t('eyebrowTeammate')}
        title={
          state.state === 'ok' ? (
            <span className="inline-flex items-center gap-3">
              <Avatar src={state.data.subject.avatarUrl} name={state.data.subject.name} size={40} />
              {state.data.subject.name}
            </span>
          ) : (
            t('teammateTitle')
          )
        }
        lead={t('teammateLead')}
        actions={
          state.state === 'ok' ? (
            <ViewOnLeetify href={leetifyProfileUrl(state.data.profile.steam64_id)} />
          ) : null
        }
      />
      {state.state === 'ok' ? (
        <>
          <ProfileOverview data={state.data} mapNames={mapNames} player={player} />
          {mine.state === 'ok' ? (
            <CompareTable
              left={{ name: state.data.subject.name, profile: state.data.profile }}
              right={{ name: t('you'), profile: mine.data.profile }}
            />
          ) : null}
          <LeetifyAttribution source={state.data.source} />
        </>
      ) : (
        <AnalyticsStateView state={state} self={false} />
      )}
    </PageContainer>
  );
}
