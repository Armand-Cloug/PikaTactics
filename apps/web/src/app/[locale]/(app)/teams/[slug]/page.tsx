import { Badge, Button, Panel, PanelBody, PanelHeader } from '@pika-tactics/ui';
import { BookOpen } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { InvitationsPanel } from '@/features/teams/invitations-panel';
import { MembersPanel } from '@/features/teams/members-panel';
import { RostersPanel } from '@/features/teams/rosters-panel';
import { TeamDangerZone } from '@/features/teams/team-danger-zone';
import { TeamIdentityForm } from '@/features/teams/team-identity-form';
import { enterLocale } from '@/i18n/locale';
import { Link } from '@/i18n/navigation';
import { ApiRequestError, apiServerFetch, getCurrentUser } from '@/lib/api-server';
import type { RosterView, TeamInvitationView, TeamMemberView, TeamSummary } from '@/lib/api-types';

async function loadTeam(slug: string) {
  const base = `/api/v1/teams/${encodeURIComponent(slug)}`;
  try {
    const team = await apiServerFetch<TeamSummary>(base);
    const can = (permission: TeamSummary['myPermissions'][number]) =>
      team.myPermissions.includes(permission);
    const [{ members }, { rosters }, invitations] = await Promise.all([
      apiServerFetch<{ members: TeamMemberView[] }>(`${base}/members`),
      apiServerFetch<{ rosters: RosterView[] }>(`${base}/rosters`),
      can('team.invitations.manage')
        ? apiServerFetch<{ invitations: TeamInvitationView[] }>(`${base}/invitations`).then(
            (result) => result.invitations,
          )
        : Promise.resolve(null),
    ]);
    return { team, members, rosters, invitations, can };
  } catch (error) {
    if (error instanceof ApiRequestError && (error.status === 404 || error.status === 400))
      notFound();
    throw error;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  return { title: slug };
}

export default async function TeamPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  await enterLocale(params);
  const { slug } = await params;
  const [t, user, { team, members, rosters, invitations, can }] = await Promise.all([
    getTranslations('teams'),
    getCurrentUser(),
    loadTeam(slug),
  ]);
  const me = members.find((member) => member.user.id === user?.id) ?? null;

  return (
    <PageContainer>
      <PageHeader
        eyebrow={team.tag ? `${t('eyebrow')} · ${team.tag}` : t('eyebrow')}
        title={team.name}
        lead={team.description ?? undefined}
        actions={
          <>
            <Badge
              tone={team.myRole === 'OWNER' ? 'accent' : 'neutral'}
            >{`${t('yourRole')} : ${t(`roles.${team.myRole}`)}`}</Badge>
            {can('team.strategies.view') ? (
              <Button asChild size="sm" variant="secondary">
                <Link href={`/playbook?space=team:${team.slug}`}>
                  <BookOpen aria-hidden />
                  {t('playbook')}
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      <MembersPanel
        slug={team.slug}
        members={members}
        myRole={team.myRole}
        myMemberId={me?.id ?? null}
        permissions={team.myPermissions}
      />

      {invitations ? (
        <InvitationsPanel slug={team.slug} myRole={team.myRole} invitations={invitations} />
      ) : null}

      <RostersPanel
        slug={team.slug}
        rosters={rosters}
        members={members}
        canManage={can('team.rosters.manage')}
      />

      <div className="grid gap-5 lg:grid-cols-2">
        {can('team.update') ? (
          <Panel>
            <PanelHeader title={t('identityTitle')} />
            <PanelBody>
              <TeamIdentityForm
                slug={team.slug}
                name={team.name}
                tag={team.tag}
                description={team.description}
              />
            </PanelBody>
          </Panel>
        ) : null}
        <Panel className="border-danger/30">
          <PanelHeader title={t('dangerTitle')} />
          <PanelBody>
            <TeamDangerZone
              slug={team.slug}
              name={team.name}
              canDelete={can('team.delete')}
              isOwner={team.myRole === 'OWNER'}
              members={members.filter((member) => member.role !== 'OWNER')}
            />
          </PanelBody>
        </Panel>
      </div>
    </PageContainer>
  );
}
