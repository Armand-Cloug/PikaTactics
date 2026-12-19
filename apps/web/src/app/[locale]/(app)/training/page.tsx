import { Button, EmptyState, Panel, PanelBody, PanelHeader } from '@pika-tactics/ui';
import { monthRange, monthSchema, utcToWallDate } from '@pika-tactics/validation';
import { CalendarCheck, Plus, Swords, Users } from 'lucide-react';
import type { Metadata } from 'next';
import { getTimeZone, getTranslations } from 'next-intl/server';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { AgendaList } from '@/features/events/agenda-list';
import { MonthCalendar } from '@/features/events/month-calendar';
import { TeamSwitcher, TrainingNav } from '@/features/training/training-nav';
import { enterLocale } from '@/i18n/locale';
import { Link } from '@/i18n/navigation';
import { loadAgenda, loadEventTeams } from '@/lib/training-server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('nav.modules');
  return { title: t('training') };
}

const UPCOMING_DAYS = 30;

export default async function TrainingPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ month?: string | string[]; team?: string | string[] }>;
}) {
  await enterLocale(params);
  const [t, timeZone, teams, query] = await Promise.all([
    getTranslations('training'),
    getTimeZone(),
    loadEventTeams(),
    searchParams,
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

  const now = new Date();
  const today = utcToWallDate(now, timeZone);
  const month =
    typeof query.month === 'string' && monthSchema.safeParse(query.month).success
      ? query.month
      : today.slice(0, 7);
  const team =
    typeof query.team === 'string' && teams.some((entry) => entry.slug === query.team)
      ? query.team
      : null;
  const range = monthRange(month, timeZone) ?? monthRange(today.slice(0, 7), timeZone);
  const [events, upcoming] = await Promise.all([
    range ? loadAgenda(range.from, range.to, team ?? undefined) : Promise.resolve([]),
    loadAgenda(now, new Date(now.getTime() + UPCOMING_DAYS * 86_400_000), team ?? undefined),
  ]);
  const next = upcoming.filter((event) => event.status !== 'CANCELLED').slice(0, 8);
  const href = (next: { month?: string; team?: string | null }) => {
    const params = new URLSearchParams();
    const m = next.month ?? month;
    if (m !== today.slice(0, 7)) params.set('month', m);
    const tm = next.team === undefined ? team : next.team;
    if (tm) params.set('team', tm);
    const search = params.toString();
    return search ? `/training?${search}` : '/training';
  };
  const canTrain = teams.some((entry) => entry.canManageTraining);
  const canMatch = teams.some((entry) => entry.canManageMatches);

  return (
    <PageContainer>
      <PageHeader
        eyebrow={t('eyebrow')}
        title={t('title')}
        lead={t('lead')}
        actions={
          <>
            {canMatch ? (
              <Button asChild variant="secondary">
                <Link href={team ? `/matches/new?team=${team}` : '/matches/new'}>
                  <Swords aria-hidden />
                  {t('newMatch')}
                </Link>
              </Button>
            ) : null}
            {canTrain ? (
              <Button asChild variant="primary">
                <Link href={team ? `/training/new?team=${team}` : '/training/new'}>
                  <Plus aria-hidden />
                  {t('newSession')}
                </Link>
              </Button>
            ) : null}
          </>
        }
      />
      <TrainingNav current="calendar" team={team} />
      <TeamSwitcher
        teams={teams}
        current={team}
        allLabel={t('allTeams')}
        hrefFor={(slug) => href({ team: slug })}
      />
      <div className="grid gap-5 xl:grid-cols-[1fr_22rem]">
        <Panel aria-label={t('calendar')} className="min-w-0">
          <PanelBody>
            <MonthCalendar
              month={month}
              today={today}
              timeZone={timeZone}
              events={events}
              hrefFor={(target) => href({ month: target })}
            />
          </PanelBody>
        </Panel>
        <Panel aria-label={t('upcoming')}>
          <PanelHeader title={t('upcoming')} />
          <PanelBody className="pt-1">
            {next.length === 0 ? (
              <EmptyState
                icon={<CalendarCheck />}
                title={t('upcomingEmptyTitle')}
                description={canTrain ? t('upcomingEmptyManage') : t('upcomingEmptyText')}
              />
            ) : (
              <AgendaList events={next} showTeam={!team && teams.length > 1} />
            )}
          </PanelBody>
        </Panel>
      </div>
    </PageContainer>
  );
}
