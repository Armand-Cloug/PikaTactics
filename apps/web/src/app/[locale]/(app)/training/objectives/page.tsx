import { EmptyState } from '@pika-tactics/ui';
import type { LeetifyObjectiveMetric } from '@pika-tactics/validation';
import { Users } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { LeetifyAttribution } from '@/features/analytics/attribution';
import { ObjectivesBoard, type LeetifyValues } from '@/features/training/objectives-board';
import { TeamSwitcher, TrainingNav } from '@/features/training/training-nav';
import { enterLocale } from '@/i18n/locale';
import { loadAnalytics } from '@/lib/analytics-server';
import { getCurrentUser } from '@/lib/api-server';
import type { AnalyticsProfileResponse, LeetifySource } from '@/lib/api-types';
import { loadEventTeams, loadMembers, loadObjectives, pickTeam } from '@/lib/training-server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('training.nav');
  return { title: t('objectives') };
}

/** Valeur d'une métrique `rating.*` / `ranks.*` dans le profil Leetify (lecture seule). */
function metricValue(profile: AnalyticsProfileResponse['profile'], metric: LeetifyObjectiveMetric) {
  const [group, key] = metric.split('.') as ['rating' | 'ranks', string];
  const source = (group === 'rating' ? profile.rating : profile.ranks) as
    Record<string, unknown> | null | undefined;
  const value = source?.[key];
  return typeof value === 'number' ? value : null;
}

export default async function ObjectivesPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ team?: string | string[] }>;
}) {
  await enterLocale(params);
  const [t, user, teams, query] = await Promise.all([
    getTranslations('training'),
    getCurrentUser(),
    loadEventTeams(),
    searchParams,
  ]);
  const team = pickTeam(teams, query.team);
  if (!team || !user) {
    return (
      <PageContainer>
        <PageHeader eyebrow={t('eyebrow')} title={t('nav.objectives')} />
        <EmptyState icon={<Users />} title={t('noTeamTitle')} description={t('noTeamText')} />
      </PageContainer>
    );
  }
  const [objectives, members] = await Promise.all([
    loadObjectives(team.slug),
    loadMembers(team.slug),
  ]);
  const myMemberId = members.find((member) => member.user.id === user.id)?.id ?? null;
  // Valeurs Leetify actuelles des métriques citées par mes objectifs : lues dans le
  // cache temporaire, jamais enregistrées (ADR 0019, ADR 0020).
  const cited = objectives
    .filter((objective) => objective.member?.id === myMemberId && objective.leetifyMetric)
    .map((objective) => objective.leetifyMetric as LeetifyObjectiveMetric);
  let leetify: LeetifyValues | null = null;
  let source: LeetifySource | null = null;
  if (cited.length > 0) {
    const profile = await loadAnalytics<AnalyticsProfileResponse>(
      '/api/v1/analytics/players/me',
    ).catch(() => null);
    if (profile?.state === 'ok') {
      source = profile.data.source;
      leetify = Object.fromEntries(
        cited.map((metric) => [metric, metricValue(profile.data.profile, metric)]),
      );
    }
  }
  return (
    <PageContainer>
      <PageHeader eyebrow={t('eyebrow')} title={t('nav.objectives')} lead={t('objectives.lead')} />
      <TrainingNav current="objectives" team={team.slug} />
      <TeamSwitcher
        teams={teams}
        current={team.slug}
        hrefFor={(slug) => `/training/objectives?team=${slug}`}
      />
      <ObjectivesBoard
        team={team.slug}
        objectives={objectives}
        members={members}
        canManage={team.canManageTraining}
        myMemberId={myMemberId}
        leetify={leetify}
      />
      {leetify ? <LeetifyAttribution source={source} /> : null}
    </PageContainer>
  );
}
