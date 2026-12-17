import {
  Avatar,
  Badge,
  Button,
  Callout,
  EmptyState,
  Panel,
  PanelBody,
  PanelHeader,
} from '@pika-tactics/ui';
import { ArrowRight, BookOpen, CalendarCheck, ChartLine, Plus, Users } from 'lucide-react';
import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import { enterLocale } from '@/i18n/locale';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { Link } from '@/i18n/navigation';
import { apiServerFetch, getCurrentUser } from '@/lib/api-server';
import type { TeamSummary } from '@/lib/api-types';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('nav.modules');
  return { title: t('dashboard') };
}

export default async function DashboardPage({ params }: { params: Promise<{ locale: string }> }) {
  await enterLocale(params);
  const [t, tTeams, format, user, { teams }] = await Promise.all([
    getTranslations('dashboard'),
    getTranslations('teams'),
    getFormatter(),
    getCurrentUser(),
    apiServerFetch<{ teams: TeamSummary[] }>('/api/v1/teams'),
  ]);
  if (!user) return null;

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
        {[
          {
            key: 'strategies',
            icon: BookOpen,
            title: t('strategiesTitle'),
            text: t('strategiesUnavailable'),
          },
          {
            key: 'schedule',
            icon: CalendarCheck,
            title: t('scheduleTitle'),
            text: t('scheduleUnavailable'),
          },
          {
            key: 'performance',
            icon: ChartLine,
            title: t('performanceTitle'),
            text: t('performanceUnavailable'),
          },
        ].map(({ key, icon: Icon, title, text }) => (
          <Panel key={key}>
            <PanelHeader
              title={
                <span className="inline-flex items-center gap-2">
                  <Icon className="size-4 text-fg-3" aria-hidden />
                  {title}
                </span>
              }
              titleAs="h2"
            />
            <PanelBody>
              <Callout tone="info">{text}</Callout>
            </PanelBody>
          </Panel>
        ))}
      </div>
    </PageContainer>
  );
}
