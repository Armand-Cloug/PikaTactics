import { EmptyState, Panel, PanelBody, PanelHeader } from '@pika-tactics/ui';
import { Users } from 'lucide-react';
import type { Metadata } from 'next';
import { getTimeZone, getTranslations } from 'next-intl/server';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { MemberProgressView, TeamProgressView } from '@/features/training/progress-views';
import { TeamSwitcher, TrainingNav } from '@/features/training/training-nav';
import { enterLocale } from '@/i18n/locale';
import { Link } from '@/i18n/navigation';
import { getCurrentUser } from '@/lib/api-server';
import {
  loadEventTeams,
  loadMemberProgress,
  loadMembers,
  loadTeamProgress,
  pickTeam,
} from '@/lib/training-server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('training.nav');
  return { title: t('progress') };
}

export default async function ProgressPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ team?: string | string[]; member?: string | string[] }>;
}) {
  await enterLocale(params);
  const [t, timeZone, user, teams, query] = await Promise.all([
    getTranslations('training'),
    getTimeZone(),
    getCurrentUser(),
    loadEventTeams(),
    searchParams,
  ]);
  const team = pickTeam(teams, query.team);
  if (!team || !user) {
    return (
      <PageContainer>
        <PageHeader eyebrow={t('eyebrow')} title={t('nav.progress')} />
        <EmptyState icon={<Users />} title={t('noTeamTitle')} description={t('noTeamText')} />
      </PageContainer>
    );
  }
  const [progress, members] = await Promise.all([
    loadTeamProgress(team.slug, timeZone),
    loadMembers(team.slug),
  ]);
  const me = members.find((member) => member.user.id === user.id) ?? null;
  // Progression individuelle : la sienne ; l'encadrement peut consulter chaque membre.
  const viewable = team.canManageTraining ? members : me ? [me] : [];
  const requested = typeof query.member === 'string' ? query.member : (me?.id ?? null);
  const selected = viewable.find((member) => member.id === requested) ?? null;
  const memberProgress = selected ? await loadMemberProgress(team.slug, selected.id) : null;
  const base = `/training/progress?team=${team.slug}`;

  return (
    <PageContainer>
      <PageHeader eyebrow={t('eyebrow')} title={t('nav.progress')} lead={t('progress.lead')} />
      <TrainingNav current="progress" team={team.slug} />
      <TeamSwitcher
        teams={teams}
        current={team.slug}
        hrefFor={(slug) => `/training/progress?team=${slug}`}
      />
      <section aria-labelledby="team-progress" className="space-y-3">
        <h2
          id="team-progress"
          className="font-display text-xl font-bold uppercase tracking-wide text-fg"
        >
          {t('progress.teamTitle')}
        </h2>
        <TeamProgressView progress={progress} canManage={team.canManageTraining} />
      </section>
      {memberProgress && selected ? (
        <section aria-labelledby="member-progress" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2
              id="member-progress"
              className="font-display text-xl font-bold uppercase tracking-wide text-fg"
            >
              {selected.id === me?.id
                ? t('progress.myTitle')
                : t('progress.memberTitle', { name: selected.user.name })}
            </h2>
          </div>
          {viewable.length > 1 ? (
            <Panel aria-label={t('progress.members')}>
              <PanelHeader title={t('progress.members')} />
              <PanelBody>
                <ul className="flex flex-wrap gap-1.5">
                  {viewable.map((member) => (
                    <li key={member.id}>
                      <Link
                        href={`${base}&member=${member.id}`}
                        aria-current={member.id === selected.id ? 'true' : undefined}
                        className={
                          member.id === selected.id
                            ? 'inline-flex min-h-9 items-center rounded-md border border-accent bg-accent/10 px-3 text-sm text-fg'
                            : 'inline-flex min-h-9 items-center rounded-md border border-line-strong px-3 text-sm text-fg-2 hover:bg-raised hover:text-fg'
                        }
                      >
                        {member.user.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </PanelBody>
            </Panel>
          ) : null}
          <MemberProgressView progress={memberProgress} />
        </section>
      ) : null}
    </PageContainer>
  );
}
