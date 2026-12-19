import { Callout, Panel, PanelBody } from '@pika-tactics/ui';
import { utcToWallDate } from '@pika-tactics/validation';
import type { Metadata } from 'next';
import { getTimeZone, getTranslations } from 'next-intl/server';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { MatchForm } from '@/features/matches/match-form';
import { enterLocale } from '@/i18n/locale';
import { loadEventTeams, loadPlayableMaps, loadRosters, pickTeam } from '@/lib/training-server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('matches');
  return { title: t('newMatch') };
}

export default async function NewMatchPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ team?: string | string[] }>;
}) {
  await enterLocale(params);
  const [t, timeZone, teams, query] = await Promise.all([
    getTranslations('matches'),
    getTimeZone(),
    loadEventTeams(),
    searchParams,
  ]);
  const manageable = teams.filter((team) => team.canManageMatches);
  const team = pickTeam(manageable, query.team);
  if (!team) {
    return (
      <PageContainer>
        <PageHeader eyebrow={t('eyebrow')} title={t('newMatch')} />
        <Callout tone="info">{t('cannotManage')}</Callout>
      </PageContainer>
    );
  }
  const [rosters, maps] = await Promise.all([loadRosters(team.slug), loadPlayableMaps()]);
  const now = new Date();
  const tomorrow = utcToWallDate(new Date(now.getTime() + 86_400_000), timeZone);
  return (
    <PageContainer>
      <PageHeader eyebrow={t('eyebrow')} title={t('newMatch')} lead={t('newMatchLead')} />
      <Panel aria-label={t('newMatch')} className="max-w-3xl">
        <PanelBody>
          <MatchForm
            teams={manageable}
            team={team.slug}
            rosters={rosters}
            defaultStart={`${tomorrow}T20:00`}
            activeDutyCount={maps.filter((map) => map.activeDuty).length}
          />
        </PanelBody>
      </Panel>
    </PageContainer>
  );
}
