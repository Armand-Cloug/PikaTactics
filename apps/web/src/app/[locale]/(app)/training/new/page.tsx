import { Callout, Panel, PanelBody } from '@pika-tactics/ui';
import { utcToWallDate } from '@pika-tactics/validation';
import type { Metadata } from 'next';
import { getTimeZone, getTranslations } from 'next-intl/server';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { SessionForm } from '@/features/training/session-form';
import { enterLocale } from '@/i18n/locale';
import { loadEventTeams, loadMatches, loadRosters, pickTeam } from '@/lib/training-server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('training');
  return { title: t('newSession') };
}

export default async function NewSessionPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ team?: string | string[]; match?: string | string[] }>;
}) {
  await enterLocale(params);
  const [t, timeZone, teams, query] = await Promise.all([
    getTranslations('training'),
    getTimeZone(),
    loadEventTeams(),
    searchParams,
  ]);
  const manageable = teams.filter((team) => team.canManageTraining);
  const team = pickTeam(manageable, query.team);
  if (!team) {
    return (
      <PageContainer>
        <PageHeader eyebrow={t('eyebrow')} title={t('newSession')} />
        <Callout tone="info">{t('cannotManage')}</Callout>
      </PageContainer>
    );
  }
  const now = new Date();
  const [rosters, matches] = await Promise.all([
    loadRosters(team.slug),
    loadMatches(team.slug, { from: now.toISOString(), limit: 50 }),
  ]);
  // Proposition par défaut : demain, 20 h (fuseau d'affichage).
  const tomorrow = utcToWallDate(new Date(now.getTime() + 86_400_000), timeZone);
  return (
    <PageContainer>
      <PageHeader eyebrow={t('eyebrow')} title={t('newSession')} lead={t('newSessionLead')} />
      <Panel aria-label={t('newSession')} className="max-w-3xl">
        <PanelBody>
          <SessionForm
            teams={manageable}
            team={team.slug}
            rosters={rosters}
            matches={matches.filter((match) => match.status === 'SCHEDULED')}
            defaultStart={`${tomorrow}T20:00`}
            defaultMatchId={
              typeof query.match === 'string' && matches.some((match) => match.id === query.match)
                ? query.match
                : ''
            }
          />
        </PanelBody>
      </Panel>
    </PageContainer>
  );
}
