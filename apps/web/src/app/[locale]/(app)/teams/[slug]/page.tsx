import {
  Avatar,
  Badge,
  Panel,
  PanelBody,
  PanelHeader,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from '@pika-tactics/ui';
import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import { enterLocale } from '@/i18n/locale';
import { notFound } from 'next/navigation';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { TeamDangerZone } from '@/features/teams/team-danger-zone';
import { TeamIdentityForm } from '@/features/teams/team-identity-form';
import { ApiRequestError, apiServerFetch } from '@/lib/api-server';
import type { TeamMemberView, TeamSummary } from '@/lib/api-types';

async function loadTeam(slug: string) {
  try {
    const [team, { members }] = await Promise.all([
      apiServerFetch<TeamSummary>(`/api/v1/teams/${encodeURIComponent(slug)}`),
      apiServerFetch<{ members: TeamMemberView[] }>(
        `/api/v1/teams/${encodeURIComponent(slug)}/members`,
      ),
    ]);
    return { team, members };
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
  const [t, format, { team, members }] = await Promise.all([
    getTranslations('teams'),
    getFormatter(),
    loadTeam(slug),
  ]);
  const can = (permission: TeamSummary['myPermissions'][number]) =>
    team.myPermissions.includes(permission);

  return (
    <PageContainer>
      <PageHeader
        eyebrow={team.tag ? `${t('eyebrow')} · ${team.tag}` : t('eyebrow')}
        title={team.name}
        lead={team.description ?? undefined}
        actions={
          <Badge
            tone={team.myRole === 'OWNER' ? 'accent' : 'neutral'}
          >{`${t('yourRole')} : ${t(`roles.${team.myRole}`)}`}</Badge>
        }
      />

      <Panel>
        <PanelHeader
          title={t('membersTitle')}
          actions={<span className="font-mono text-xs text-fg-2">{members.length}</span>}
        />
        <Table>
          <THead>
            <tr>
              <TH>{t('member')}</TH>
              <TH>{t('teamRole')}</TH>
              <TH className="hidden sm:table-cell">{t('inGameRoles')}</TH>
              <TH className="hidden md:table-cell">{t('joined')}</TH>
            </tr>
          </THead>
          <TBody>
            {members.map((member) => (
              <TR key={member.id}>
                <TD>
                  <span className="flex items-center gap-2.5">
                    <Avatar src={member.user.avatarUrl} name={member.user.name} size={28} />
                    <span className="truncate font-medium">{member.user.name}</span>
                  </span>
                </TD>
                <TD>
                  <Badge tone={member.role === 'OWNER' ? 'accent' : 'neutral'}>
                    {t(`roles.${member.role}`)}
                  </Badge>
                </TD>
                <TD className="hidden sm:table-cell">
                  {member.inGameRoles.length ? (
                    <span className="flex flex-wrap gap-1">
                      {member.inGameRoles.map((role) => (
                        <Badge key={role} tone="violet">
                          {t(`inGame.${role}`)}
                        </Badge>
                      ))}
                    </span>
                  ) : (
                    <span className="text-fg-3">{t('none')}</span>
                  )}
                </TD>
                <TD className="hidden text-fg-2 md:table-cell">
                  {format.dateTime(new Date(member.joinedAt), { dateStyle: 'medium' })}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Panel>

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
            />
          </PanelBody>
        </Panel>
      </div>
    </PageContainer>
  );
}
