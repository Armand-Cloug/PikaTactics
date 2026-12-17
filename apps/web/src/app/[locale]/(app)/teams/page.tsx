import { Badge, Callout, EmptyState, Panel } from '@pika-tactics/ui';
import { ChevronRight, Users } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { enterLocale } from '@/i18n/locale';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { CreateTeamDialog } from '@/features/teams/create-team-dialog';
import { Link } from '@/i18n/navigation';
import { apiServerFetch } from '@/lib/api-server';
import type { TeamSummary } from '@/lib/api-types';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('teams');
  return { title: t('title') };
}

export default async function TeamsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ create?: string }>;
}) {
  await enterLocale(params);
  const { create } = await searchParams;
  const [t, tDash, { teams }] = await Promise.all([
    getTranslations('teams'),
    getTranslations('dashboard'),
    apiServerFetch<{ teams: TeamSummary[] }>('/api/v1/teams'),
  ]);

  return (
    <PageContainer>
      <PageHeader
        eyebrow={t('eyebrow')}
        title={t('title')}
        lead={t('lead')}
        actions={<CreateTeamDialog defaultOpen={create === '1'} />}
      />
      <Callout tone="info">{t('invitationsPlanned')}</Callout>
      {teams.length === 0 ? (
        <EmptyState icon={<Users />} title={t('emptyTitle')} description={t('emptyText')} />
      ) : (
        <Panel>
          <ul className="divide-y divide-line">
            {teams.map((team) => (
              <li key={team.id}>
                <Link
                  href={`/teams/${team.slug}`}
                  className="flex items-center gap-4 px-5 py-4 transition-colors hover:bg-raised/50"
                >
                  <span className="grid size-11 shrink-0 place-items-center rounded-sm border border-line-strong bg-raised font-display text-base font-extrabold text-accent">
                    {team.tag ?? team.name.slice(0, 2).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-display text-lg font-bold uppercase tracking-wide">
                      {team.name}
                    </span>
                    <span className="block truncate text-xs text-fg-2">
                      <span className="font-mono">/{team.slug}</span> ·{' '}
                      {tDash('members', { count: team.memberCount })}
                    </span>
                  </span>
                  <Badge tone={team.myRole === 'OWNER' ? 'accent' : 'neutral'}>
                    {t(`roles.${team.myRole}`)}
                  </Badge>
                  <ChevronRight className="size-4 text-fg-3" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </PageContainer>
  );
}
