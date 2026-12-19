import { TRAINING_STATUSES } from '@pika-tactics/validation';
import { Badge, Panel, PanelBody, PanelHeader } from '@pika-tactics/ui';
import { Clock, MapPin, Swords } from 'lucide-react';
import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { AvailabilityBlock } from '@/features/events/availability-summary';
import { ChecklistPanel } from '@/features/events/checklist-panel';
import { CommentsPanel } from '@/features/events/comments-panel';
import { EventActions, ReportPanel } from '@/features/events/event-actions';
import { TRAINING_STATUS_TONE } from '@/features/events/event-meta';
import { SessionParticipants } from '@/features/training/session-participants';
import { SessionPlan } from '@/features/training/session-plan';
import { enterLocale } from '@/i18n/locale';
import { Link } from '@/i18n/navigation';
import { loadMembers, loadSession, loadTeamResources } from '@/lib/training-server';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const session = await loadSession(id);
  return { title: session.title };
}

export default async function SessionPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  await enterLocale(params);
  const { id } = await params;
  const [t, te, format, session] = await Promise.all([
    getTranslations('training'),
    getTranslations('events'),
    getFormatter(),
    loadSession(id),
  ]);
  const [resources, members] = session.canManage
    ? await Promise.all([loadTeamResources(session.team.slug), loadMembers(session.team.slug)])
    : [null, null];
  const url = `/api/v1/training-sessions/${session.id}`;
  const me = session.participants.find((entry) => entry.member.id === session.myMemberId);
  const start = new Date(session.startsAt);
  const end = new Date(session.endsAt);

  return (
    <PageContainer>
      <PageHeader
        eyebrow={
          <Link href={`/teams/${session.team.slug}`} className="hover:text-fg">
            {session.team.name}
          </Link>
        }
        title={session.title}
        actions={
          <EventActions
            url={url}
            editHref={`/training/sessions/${session.id}/edit`}
            afterDelete="/training"
            canManage={session.canManage}
            statuses={TRAINING_STATUSES}
            current={session.status}
          />
        }
      />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-fg-2">
        <Badge>{t(`kinds.${session.kind}`)}</Badge>
        <Badge tone={TRAINING_STATUS_TONE[session.status]}>{te(`status.${session.status}`)}</Badge>
        <span className="inline-flex items-center gap-1.5 font-mono">
          <Clock className="size-4 text-fg-3" aria-hidden />
          <time dateTime={session.startsAt}>
            {format.dateTimeRange(start, end, {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </time>
        </span>
        {session.location ? (
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="size-4 text-fg-3" aria-hidden />
            {session.location}
          </span>
        ) : null}
        {session.opponent ? <span>{te('versus', { opponent: session.opponent })}</span> : null}
        {session.match ? (
          <Link
            href={`/matches/${session.match.id}`}
            className="inline-flex items-center gap-1.5 text-accent hover:underline"
          >
            <Swords className="size-4" aria-hidden />
            {t('preparesMatch', { opponent: session.match.opponentName })}
          </Link>
        ) : null}
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_22rem] lg:grid-rows-[auto_1fr]">
        <AvailabilityBlock
          url={url}
          me={me}
          counts={session.availability}
          className="lg:col-start-2 lg:row-start-1"
        />
        <div className="min-w-0 space-y-5 lg:col-start-1 lg:row-span-2 lg:row-start-1">
          {session.goals || session.notes ? (
            <Panel aria-label={t('briefing')}>
              <PanelHeader title={t('briefing')} />
              <PanelBody className="grid gap-4 sm:grid-cols-2">
                {session.goals ? (
                  <div>
                    <h3 className="eyebrow mb-1">{t('form.goals')}</h3>
                    <p className="whitespace-pre-line text-sm text-fg">{session.goals}</p>
                  </div>
                ) : null}
                {session.notes ? (
                  <div>
                    <h3 className="eyebrow mb-1">{t('form.notes')}</h3>
                    <p className="whitespace-pre-line text-sm text-fg">{session.notes}</p>
                  </div>
                ) : null}
              </PanelBody>
            </Panel>
          ) : null}
          <SessionPlan
            sessionId={session.id}
            team={session.team.slug}
            items={session.plan}
            canManage={session.canManage}
            resources={resources}
          />
          <ReportPanel
            url={url}
            report={session.report}
            reportedAt={session.reportedAt}
            canManage={session.canManage}
          />
          <CommentsPanel url={url} comments={session.comments} />
        </div>
        <div className="space-y-5 lg:col-start-2 lg:row-start-2">
          <SessionParticipants
            sessionId={session.id}
            participants={session.participants}
            members={members}
            canManage={session.canManage}
            myMemberId={session.myMemberId}
          />
          <ChecklistPanel url={url} items={session.checklist} canManage={session.canManage} />
        </div>
      </div>
    </PageContainer>
  );
}
