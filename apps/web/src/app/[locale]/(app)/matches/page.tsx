import { Badge, Button, EmptyState, Panel, PanelBody, PanelHeader } from '@pika-tactics/ui';
import { Plus, Swords, Users } from 'lucide-react';
import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { AVAILABILITY_TONE, MATCH_STATUS_TONE } from '@/features/events/event-meta';
import { TeamSwitcher } from '@/features/training/training-nav';
import { enterLocale } from '@/i18n/locale';
import { Link } from '@/i18n/navigation';
import type { MatchSummary } from '@/lib/api-types';
import { loadEventTeams, loadMatches, loadPlayableMaps } from '@/lib/training-server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('nav.modules');
  return { title: t('matches') };
}

async function MatchList({
  matches,
  showTeam,
  mapNames,
}: {
  matches: MatchSummary[];
  showTeam: boolean;
  mapNames: Record<string, string>;
}) {
  const t = await getTranslations('matches');
  const te = await getTranslations('events');
  const format = await getFormatter();
  return (
    <ul className="divide-y divide-line">
      {matches.map((match) => (
        <li key={match.id} className="group relative flex flex-wrap items-start gap-3 py-3">
          <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-sm border border-side-t/50 bg-side-t/10 text-amber-300">
            <Swords className="size-4" aria-hidden />
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-mono text-xs text-fg-2">
              <time dateTime={match.scheduledAt}>
                {format.dateTime(new Date(match.scheduledAt), {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </time>
              {showTeam ? ` · ${match.team.tag ?? match.team.name}` : ''}
              {match.competition ? ` · ${match.competition}` : ''}
            </p>
            <p className="font-medium text-fg">
              <Link
                href={`/matches/${match.id}`}
                className="after:absolute after:inset-0 focus-visible:outline-none group-focus-within:text-accent"
              >
                {te('versus', { opponent: match.opponentName })}
              </Link>
            </p>
            <div className="flex flex-wrap gap-1.5">
              <Badge>{match.format}</Badge>
              {match.status !== 'SCHEDULED' ? (
                <Badge tone={MATCH_STATUS_TONE[match.status]}>{te(`status.${match.status}`)}</Badge>
              ) : null}
              {match.myAvailability && match.status === 'SCHEDULED' ? (
                <Badge tone={AVAILABILITY_TONE[match.myAvailability]}>
                  {te(`availabilityShort.${match.myAvailability}`)}
                </Badge>
              ) : null}
              {match.maps.map((map) => (
                <Badge key={map.mapSlug}>
                  {mapNames[map.mapSlug] ?? map.mapSlug}
                  {map.scoreUs !== null && map.scoreThem !== null
                    ? ` ${map.scoreUs}:${map.scoreThem}`
                    : ''}
                </Badge>
              ))}
            </div>
          </div>
          {match.maps.some((map) => map.scoreUs !== null) ? (
            <span className="font-display text-2xl font-extrabold tabular-nums text-fg">
              {t('series', { us: match.series.us, them: match.series.them })}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export default async function MatchesPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ team?: string | string[] }>;
}) {
  const locale = await enterLocale(params);
  const [t, teams, query, maps] = await Promise.all([
    getTranslations('matches'),
    loadEventTeams(),
    searchParams,
    loadPlayableMaps(),
  ]);
  if (teams.length === 0) {
    return (
      <PageContainer>
        <PageHeader eyebrow={t('eyebrow')} title={t('title')} lead={t('lead')} />
        <EmptyState
          icon={<Users />}
          title={t('noTeamTitle')}
          description={t('noTeamText')}
          action={
            <Button asChild variant="primary">
              <Link href="/teams">{t('goToTeams')}</Link>
            </Button>
          }
        />
      </PageContainer>
    );
  }
  const team =
    typeof query.team === 'string' && teams.some((entry) => entry.slug === query.team)
      ? query.team
      : null;
  const scope = team ? teams.filter((entry) => entry.slug === team) : teams;
  const now = new Date().toISOString();
  const [upcomingLists, pastLists] = await Promise.all([
    Promise.all(scope.map((entry) => loadMatches(entry.slug, { from: now, limit: 30 }))),
    Promise.all(scope.map((entry) => loadMatches(entry.slug, { to: now, limit: 30 }))),
  ]);
  const upcoming = upcomingLists
    .flat()
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
    .slice(0, 30);
  const past = pastLists
    .flat()
    .sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt))
    .slice(0, 30);
  const mapNames = Object.fromEntries(maps.map((map) => [map.slug, map.name[locale]]));
  const canCreate = scope.some((entry) => entry.canManageMatches);
  const showTeam = !team && teams.length > 1;

  return (
    <PageContainer>
      <PageHeader
        eyebrow={t('eyebrow')}
        title={t('title')}
        lead={t('lead')}
        actions={
          canCreate ? (
            <Button asChild variant="primary">
              <Link href={team ? `/matches/new?team=${team}` : '/matches/new'}>
                <Plus aria-hidden />
                {t('newMatch')}
              </Link>
            </Button>
          ) : null
        }
      />
      <TeamSwitcher
        teams={teams}
        current={team}
        allLabel={t('allTeams')}
        hrefFor={(slug) => (slug ? `/matches?team=${slug}` : '/matches')}
      />
      <div className="grid gap-5 xl:grid-cols-2">
        <Panel aria-label={t('upcoming')}>
          <PanelHeader title={t('upcoming')} />
          <PanelBody className="pt-1">
            {upcoming.length === 0 ? (
              <EmptyState
                icon={<Swords />}
                title={t('upcomingEmptyTitle')}
                description={canCreate ? t('upcomingEmptyManage') : t('upcomingEmptyText')}
              />
            ) : (
              <MatchList matches={upcoming} showTeam={showTeam} mapNames={mapNames} />
            )}
          </PanelBody>
        </Panel>
        <Panel aria-label={t('past')}>
          <PanelHeader title={t('past')} />
          <PanelBody className="pt-1">
            {past.length === 0 ? (
              <p className="py-4 text-sm text-fg-2">{t('pastEmpty')}</p>
            ) : (
              <MatchList matches={past} showTeam={showTeam} mapNames={mapNames} />
            )}
          </PanelBody>
        </Panel>
      </div>
      <p className="text-xs text-fg-3">{t('resultNote')}</p>
    </PageContainer>
  );
}
