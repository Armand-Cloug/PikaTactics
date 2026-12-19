import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  Panel,
  PanelBody,
  PanelHeader,
  SideBadge,
} from '@pika-tactics/ui';
import { ArrowRight, BookOpen, CalendarCheck, Plus, Users } from 'lucide-react';
import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import { enterLocale } from '@/i18n/locale';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { Link } from '@/i18n/navigation';
import { apiServerFetch, getCurrentUser } from '@/lib/api-server';
import type { TeamSummary } from '@/lib/api-types';
import { loadLibrary, recentStrategies } from '@/lib/strategies-server';
import { DashboardPerformanceCard } from '@/features/analytics/dashboard-card';
import { loadAnalytics } from '@/lib/analytics-server';
import { AgendaList } from '@/features/events/agenda-list';
import { loadAgenda, loadObjectives } from '@/lib/training-server';
import type { AnalyticsProfileResponse } from '@/lib/api-types';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('nav.modules');
  return { title: t('dashboard') };
}

export default async function DashboardPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await enterLocale(params);
  const [t, tTeams, tStrategies, format, user, { teams }, library, performance] = await Promise.all(
    [
      getTranslations('dashboard'),
      getTranslations('teams'),
      getTranslations('strategies'),
      getFormatter(),
      getCurrentUser(),
      apiServerFetch<{ teams: TeamSummary[] }>('/api/v1/teams'),
      loadLibrary(),
      // Une indisponibilité de Leetify ne doit jamais empêcher l'affichage du tableau de bord.
      loadAnalytics<AnalyticsProfileResponse>('/api/v1/analytics/players/me').catch(() => ({
        state: 'unavailable' as const,
        reason: 'LEETIFY_UNAVAILABLE',
        retryAfterSeconds: null,
      })),
    ],
  );
  if (!user) return null;
  const recent = recentStrategies(library.spaces, 5);
  // Prochains entraînements et matchs (14 jours) ; objectifs actifs (collectifs et personnels).
  const now = new Date();
  const [agenda, objectiveLists] = await Promise.all([
    teams.length > 0
      ? loadAgenda(now, new Date(now.getTime() + 14 * 86_400_000))
      : Promise.resolve([]),
    Promise.all(
      teams.slice(0, 5).map((team) =>
        loadObjectives(team.slug)
          .then((objectives) => objectives.map((objective) => ({ objective, team })))
          .catch(() => []),
      ),
    ),
  ]);
  const upcoming = agenda.filter((event) => event.status !== 'CANCELLED').slice(0, 5);
  const objectives = objectiveLists
    .flat()
    .filter(
      ({ objective }) =>
        objective.status === 'ACTIVE' &&
        (objective.scope === 'TEAM' || objective.member?.user.id === user.id),
    )
    .slice(0, 5);
  const mapNames = new Map(library.maps.map((map) => [map.slug, map.name[locale]]));

  return (
    <PageContainer>
      <PageHeader
        eyebrow={t('eyebrow')}
        title={t('welcome', { name: user.name })}
        lead={t('lead')}
      />

      <div className="grid gap-5 xl:grid-cols-3">
        <Panel className="xl:col-span-2">
          <PanelHeader
            title={t('teamsTitle')}
            actions={
              teams.length > 0 ? (
                <Button asChild variant="ghost" size="sm">
                  <Link href="/teams">
                    {t('viewAllTeams')}
                    <ArrowRight aria-hidden />
                  </Link>
                </Button>
              ) : null
            }
          />
          <PanelBody>
            {teams.length === 0 ? (
              <EmptyState
                icon={<Users />}
                title={t('teamsEmptyTitle')}
                description={t('teamsEmptyText')}
                action={
                  <Button asChild variant="primary" size="sm">
                    <Link href="/teams?create=1">
                      <Plus aria-hidden />
                      {t('createTeam')}
                    </Link>
                  </Button>
                }
              />
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {teams.slice(0, 6).map((team) => (
                  <li key={team.id}>
                    <Link
                      href={`/teams/${team.slug}`}
                      className="group flex items-center gap-3 rounded-md border border-line bg-bg px-3 py-3 transition-colors hover:border-line-strong hover:bg-raised"
                    >
                      <span className="grid size-10 place-items-center rounded-sm border border-line-strong bg-raised font-display text-sm font-extrabold text-accent">
                        {team.tag ?? team.name.slice(0, 2).toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-fg">{team.name}</span>
                        <span className="text-xs text-fg-2">
                          {t('members', { count: team.memberCount })}
                        </span>
                      </span>
                      <Badge tone={team.myRole === 'OWNER' ? 'accent' : 'neutral'}>
                        {tTeams(`roles.${team.myRole}`)}
                      </Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader title={t('accountTitle')} />
          <PanelBody className="space-y-4">
            <div className="flex items-center gap-3">
              <Avatar src={user.avatarUrl} name={user.name} size={48} />
              <div className="min-w-0">
                <p className="truncate font-medium">{user.name}</p>
                <p className="text-xs text-fg-2">
                  {t('memberSince', {
                    date: format.dateTime(new Date(user.createdAt), { dateStyle: 'long' }),
                  })}
                </p>
              </div>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-fg-2">{t('steamId')}</dt>
              <dd className="font-mono text-xs leading-5 text-fg">{user.steamId64}</dd>
            </dl>
          </PanelBody>
        </Panel>
      </div>

      <div className="grid gap-5 md:grid-cols-3">
        <Panel>
          <PanelHeader
            title={
              <span className="inline-flex items-center gap-2">
                <BookOpen className="size-4 text-fg-3" aria-hidden />
                {t('strategiesTitle')}
              </span>
            }
            titleAs="h2"
            actions={
              <Button asChild variant="ghost" size="icon" className="size-8">
                <Link href="/playbook" aria-label={t('openPlaybook')} title={t('openPlaybook')}>
                  <ArrowRight aria-hidden />
                </Link>
              </Button>
            }
          />
          <PanelBody>
            {recent.length === 0 ? (
              <div className="grid justify-items-start gap-3">
                <p className="text-sm text-fg-2">{t('strategiesEmpty')}</p>
                <Button asChild variant="outline" size="sm">
                  <Link href="/board">
                    <Plus aria-hidden />
                    {t('newStrategy')}
                  </Link>
                </Button>
              </div>
            ) : (
              <ul className="grid gap-1">
                {recent.map((strategy) => (
                  <li key={strategy.id}>
                    <Link
                      href={`/board/${strategy.id}`}
                      className="flex items-center gap-2.5 rounded-sm px-1.5 py-1.5 hover:bg-raised"
                    >
                      <SideBadge side={strategy.side} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-fg">
                          {strategy.title}
                        </span>
                        <span className="block truncate text-xs text-fg-2">
                          {mapNames.get(strategy.mapSlug) ?? strategy.mapSlug} ·{' '}
                          {strategy.scope.type === 'team'
                            ? strategy.scope.name
                            : tStrategies('personal')}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </PanelBody>
        </Panel>
        <Panel>
          <PanelHeader
            title={
              <span className="inline-flex items-center gap-2">
                <CalendarCheck className="size-4 text-fg-3" aria-hidden />
                {t('scheduleTitle')}
              </span>
            }
            titleAs="h2"
          />
          <PanelBody className="space-y-4 pt-1">
            {upcoming.length === 0 ? (
              <p className="pt-3 text-sm text-fg-2">
                {teams.length === 0 ? t('scheduleNoTeam') : t('scheduleEmpty')}
              </p>
            ) : (
              <AgendaList events={upcoming} showTeam={teams.length > 1} compact />
            )}
            <div className="border-t border-line pt-3">
              <h3 className="eyebrow mb-2">{t('objectivesTitle')}</h3>
              {objectives.length === 0 ? (
                <p className="text-sm text-fg-2">{t('objectivesEmpty')}</p>
              ) : (
                <ul className="space-y-1.5">
                  {objectives.map(({ objective, team }) => (
                    <li key={objective.id} className="flex items-baseline justify-between gap-2">
                      <Link
                        href={`/training/objectives?team=${team.slug}`}
                        className="min-w-0 truncate text-sm text-fg hover:underline"
                      >
                        {objective.title}
                      </Link>
                      <span className="shrink-0 font-mono text-xs text-fg-3">
                        {objective.progress !== null
                          ? t('objectiveProgress', {
                              percent: Math.round(objective.progress * 100),
                            })
                          : objective.scope === 'TEAM'
                            ? (team.tag ?? team.name)
                            : t('objectiveMine')}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {teams.length > 0 ? (
              <Button asChild variant="ghost" size="sm">
                <Link href="/training">
                  {t('openTraining')}
                  <ArrowRight aria-hidden />
                </Link>
              </Button>
            ) : null}
          </PanelBody>
        </Panel>
        <DashboardPerformanceCard state={performance} />
      </div>
    </PageContainer>
  );
}
