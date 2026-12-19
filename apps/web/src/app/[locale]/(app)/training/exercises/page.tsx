import { EmptyState } from '@pika-tactics/ui';
import { Users } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { ExercisesLibrary } from '@/features/training/exercises-library';
import { TeamSwitcher, TrainingNav } from '@/features/training/training-nav';
import { enterLocale } from '@/i18n/locale';
import { loadEventTeams, loadExercises, loadPlayableMaps, pickTeam } from '@/lib/training-server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('training.nav');
  return { title: t('exercises') };
}

export default async function ExercisesPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ team?: string | string[] }>;
}) {
  const locale = await enterLocale(params);
  const [t, teams, query] = await Promise.all([
    getTranslations('training'),
    loadEventTeams(),
    searchParams,
  ]);
  const team = pickTeam(teams, query.team);
  if (!team) {
    return (
      <PageContainer>
        <PageHeader eyebrow={t('eyebrow')} title={t('nav.exercises')} />
        <EmptyState icon={<Users />} title={t('noTeamTitle')} description={t('noTeamText')} />
      </PageContainer>
    );
  }
  const [exercises, maps] = await Promise.all([loadExercises(team.slug), loadPlayableMaps()]);
  return (
    <PageContainer>
      <PageHeader eyebrow={t('eyebrow')} title={t('nav.exercises')} lead={t('exercises.lead')} />
      <TrainingNav current="exercises" team={team.slug} />
      <TeamSwitcher
        teams={teams}
        current={team.slug}
        hrefFor={(slug) => `/training/exercises?team=${slug}`}
      />
      <ExercisesLibrary
        team={team.slug}
        exercises={exercises}
        canManage={team.canManageTraining}
        canShare={team.canShare}
        maps={maps.map((map) => ({ slug: map.slug, name: map.name[locale] }))}
      />
    </PageContainer>
  );
}
