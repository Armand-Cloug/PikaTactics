import { Button, Callout, Panel, PanelBody, PanelHeader } from '@pika-tactics/ui';
import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { LeetifyAttribution, LeetifyDataTag } from '@/features/analytics/attribution';
import { SharingNotice } from '@/features/analytics/sharing-notice';
import { AnalyticsStateView } from '@/features/analytics/states';
import { TeamAnalyticsTable } from '@/features/analytics/team-analytics';
import { enterLocale } from '@/i18n/locale';
import { Link } from '@/i18n/navigation';
import { loadAnalytics, loadAnalyticsStatus } from '@/lib/analytics-server';
import { ApiRequestError, apiServerFetch, getCurrentUser } from '@/lib/api-server';
import type { TeamAnalyticsResponse, TeamSummary } from '@/lib/api-types';

async function loadTeam(slug: string): Promise<TeamSummary> {
  try {
    return await apiServerFetch<TeamSummary>(`/api/v1/teams/${encodeURIComponent(slug)}`);
  } catch (error) {
    if (error instanceof ApiRequestError && (error.status === 404 || error.status === 400))
      notFound();
    throw error;
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('analytics.team');
  return { title: t('title') };
}

export default async function TeamAnalyticsPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  await enterLocale(params);
  const { slug } = await params;
  const team = await loadTeam(slug);
  const [t, user, status, state] = await Promise.all([
    getTranslations('analytics'),
    getCurrentUser(),
    loadAnalyticsStatus(),
    // Jusqu'à 15 profils : délai plus long que la valeur par défaut des appels serveur.
    loadAnalytics<TeamAnalyticsResponse>(
      `/api/v1/teams/${encodeURIComponent(team.slug)}/analytics`,
      { signal: AbortSignal.timeout(25_000) },
    ),
  ]);
  const isAdmin = user?.permissions.includes('admin.integrations.manage') ?? false;
  const latest =
    state.state === 'ok'
      ? state.data.members
          .map((member) => member.summary)
          .filter((summary) => summary !== null)
          .sort((a, b) => b.fetchedAt.localeCompare(a.fetchedAt))[0]
      : undefined;

  return (
    <PageContainer>
      <PageHeader
        eyebrow={`${t('team.eyebrow')} · ${team.name}`}
        title={t('team.title')}
        lead={t('team.lead')}
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href={`/teams/${team.slug}`}>
              <ArrowLeft aria-hidden />
              {t('team.back')}
            </Link>
          </Button>
        }
      />
      {status.configured ? <SharingNotice enabled={status.shareWithTeams} /> : null}
      {state.state !== 'ok' ? (
        <AnalyticsStateView state={state} isAdmin={isAdmin} />
      ) : !state.data.configured ? (
        <AnalyticsStateView state={{ state: 'not_configured' }} isAdmin={isAdmin} />
      ) : (
        <>
          <Panel aria-label={t('team.tableLabel')}>
            <PanelHeader title={t('team.tableLabel')} titleAs="h2" actions={<LeetifyDataTag />} />
            <PanelBody className="space-y-3">
              <p className="text-xs text-fg-3">{t('team.note')}</p>
              {state.data.truncated ? <Callout tone="info">{t('team.truncated')}</Callout> : null}
              <TeamAnalyticsTable members={state.data.members} />
            </PanelBody>
          </Panel>
          {latest ? (
            <LeetifyAttribution
              source={{
                provider: 'leetify',
                fetchedAt: latest.fetchedAt,
                expiresAt: latest.expiresAt,
              }}
            />
          ) : null}
        </>
      )}
    </PageContainer>
  );
}
