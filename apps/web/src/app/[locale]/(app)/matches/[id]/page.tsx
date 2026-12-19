import { MATCH_STATUSES } from '@pika-tactics/validation';
import { Badge, Button, Panel, PanelBody, PanelHeader, cn } from '@pika-tactics/ui';
import { Clock, Plus, Target } from 'lucide-react';
import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { LeetifyAttribution } from '@/features/analytics/attribution';
import { AvailabilityBlock } from '@/features/events/availability-summary';
import { ChecklistPanel } from '@/features/events/checklist-panel';
import { CommentsPanel } from '@/features/events/comments-panel';
import { EventActions, ReportPanel } from '@/features/events/event-actions';
import { MATCH_STATUS_TONE, TRAINING_STATUS_TONE } from '@/features/events/event-meta';
import { MatchParticipants } from '@/features/matches/match-participants';
import { MatchPrep } from '@/features/matches/match-prep';
import { MatchResult, type LeetifyCandidates } from '@/features/matches/match-result';
import { VetoWorkbench } from '@/features/matches/veto-workbench';
import { enterLocale } from '@/i18n/locale';
import { Link } from '@/i18n/navigation';
import { loadAnalytics } from '@/lib/analytics-server';
import type { AnalyticsMatchesResponse, LeetifySource } from '@/lib/api-types';
import { loadMatch, loadMembers, loadPlayableMaps, loadTeamResources } from '@/lib/training-server';

const TABS = ['overview', 'veto', 'prep', 'result'] as const;
type Tab = (typeof TABS)[number];

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const match = await loadMatch(id);
  return { title: `${match.team.tag ?? match.team.name} vs ${match.opponentName}` };
}

async function leetifyCandidates(): Promise<{
  candidates: LeetifyCandidates;
  source: LeetifySource | null;
}> {
  const result = await loadAnalytics<AnalyticsMatchesResponse>(
    '/api/v1/analytics/players/me/matches',
  ).catch(() => ({ state: 'unavailable' as const }));
  if (result.state !== 'ok') {
    return {
      candidates: {
        state:
          result.state === 'not_configured' || result.state === 'no_data'
            ? result.state
            : 'unavailable',
      },
      source: null,
    };
  }
  return {
    source: result.data.source,
    candidates: {
      state: 'ok',
      matches: result.data.matches.slice(0, 30).map((match) => {
        const scores = match.team_scores ?? [];
        const first = scores[0]?.score;
        const second = scores[1]?.score;
        return {
          id: match.id,
          finishedAt: match.finished_at ?? null,
          mapName: match.map_name ?? null,
          scores: typeof first === 'number' && typeof second === 'number' ? [first, second] : null,
        };
      }),
    },
  };
}

export default async function MatchPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const locale = await enterLocale(params);
  const { id } = await params;
  const query = await searchParams;
  const tab: Tab = TABS.find((entry) => entry === query.tab) ?? 'overview';
  const [t, te, format, match, playable] = await Promise.all([
    getTranslations('matches'),
    getTranslations('events'),
    getFormatter(),
    loadMatch(id),
    loadPlayableMaps(),
  ]);
  const nameOf = Object.fromEntries(playable.map((map) => [map.slug, map.name[locale]]));
  const url = `/api/v1/matches/${match.id}`;
  const teamLabel = match.team.tag ?? match.team.name;
  const me = match.participants.find((entry) => entry.member.id === match.myMemberId);
  const [members, resources, leetify] = await Promise.all([
    tab === 'overview' && match.canManage ? loadMembers(match.team.slug) : null,
    tab === 'prep' && match.canManage ? loadTeamResources(match.team.slug) : null,
    tab === 'result' ? leetifyCandidates() : null,
  ]);
  return (
    <PageContainer>
      <PageHeader
        eyebrow={
          <Link href={`/teams/${match.team.slug}`} className="hover:text-fg">
            {match.team.name}
          </Link>
        }
        title={te('versusTeam', { team: teamLabel, opponent: match.opponentName })}
        actions={
          <EventActions
            url={url}
            editHref={`/matches/${match.id}/edit`}
            afterDelete="/matches"
            canManage={match.canManage}
            statuses={MATCH_STATUSES}
            current={match.status}
          />
        }
      />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-fg-2">
        <Badge>{match.format}</Badge>
        <Badge tone={MATCH_STATUS_TONE[match.status]}>{te(`status.${match.status}`)}</Badge>
        {match.competition ? <Badge>{match.competition}</Badge> : null}
        <span className="inline-flex items-center gap-1.5 font-mono">
          <Clock className="size-4 text-fg-3" aria-hidden />
          <time dateTime={match.scheduledAt}>
            {format.dateTime(new Date(match.scheduledAt), {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </time>
        </span>
        {match.maps.some((map) => map.scoreUs !== null) ? (
          <span className="font-display text-lg font-bold tabular-nums text-fg">
            {t('series', { us: match.series.us, them: match.series.them })}
          </span>
        ) : null}
      </div>

      <nav aria-label={t('tabs.label')} className="-mx-1 overflow-x-auto">
        <ul className="flex min-w-max gap-1 border-b border-line px-1">
          {TABS.map((entry) => (
            <li key={entry}>
              <Link
                href={
                  entry === 'overview'
                    ? `/matches/${match.id}`
                    : `/matches/${match.id}?tab=${entry}`
                }
                aria-current={entry === tab ? 'page' : undefined}
                className={cn(
                  '-mb-px inline-flex min-h-11 items-center border-b-2 px-3 font-display text-sm font-bold uppercase tracking-wider transition-colors',
                  'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent',
                  entry === tab
                    ? 'border-accent text-fg'
                    : 'border-transparent text-fg-2 hover:text-fg',
                )}
              >
                {t(`tabs.${entry}`)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {tab === 'overview' ? (
        <div className="grid gap-5 lg:grid-cols-[1fr_22rem] lg:grid-rows-[auto_1fr]">
          <AvailabilityBlock
            url={url}
            me={me}
            counts={match.availability}
            className="lg:col-start-2 lg:row-start-1"
          />
          <div className="min-w-0 space-y-5 lg:col-start-1 lg:row-span-2 lg:row-start-1">
            {match.notes ? (
              <Panel aria-label={t('notes')}>
                <PanelHeader title={t('notes')} />
                <PanelBody>
                  <p className="whitespace-pre-line text-sm text-fg">{match.notes}</p>
                </PanelBody>
              </Panel>
            ) : null}
            <MatchParticipants
              matchId={match.id}
              participants={match.participants}
              members={members}
              canManage={match.canManage}
              myMemberId={match.myMemberId}
            />
            <Panel aria-label={t('trainings')}>
              <PanelHeader
                title={t('trainings')}
                actions={
                  match.canManage ? (
                    <Button asChild size="sm" variant="secondary">
                      <Link href={`/training/new?team=${match.team.slug}&match=${match.id}`}>
                        <Plus aria-hidden />
                        {t('prepareSession')}
                      </Link>
                    </Button>
                  ) : null
                }
              />
              <PanelBody>
                {match.trainings.length === 0 ? (
                  <p className="text-sm text-fg-2">{t('trainingsEmpty')}</p>
                ) : (
                  <ul className="divide-y divide-line">
                    {match.trainings.map((session) => (
                      <li key={session.id} className="flex flex-wrap items-center gap-2 py-2">
                        <Target className="size-4 text-blue-300" aria-hidden />
                        <Link
                          href={`/training/sessions/${session.id}`}
                          className="text-sm font-medium text-fg hover:underline"
                        >
                          {session.title}
                        </Link>
                        <span className="font-mono text-xs text-fg-3">
                          {format.dateTime(new Date(session.startsAt), {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}
                        </span>
                        <Badge tone={TRAINING_STATUS_TONE[session.status]}>
                          {te(`status.${session.status}`)}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </PanelBody>
            </Panel>
            <CommentsPanel url={url} comments={match.comments} />
          </div>
          <div className="space-y-5 lg:col-start-2 lg:row-start-2">
            <ChecklistPanel url={url} items={match.checklist} canManage={match.canManage} />
          </div>
        </div>
      ) : null}

      {tab === 'veto' ? (
        <VetoWorkbench
          matchId={match.id}
          format={match.format}
          veto={match.veto}
          maps={playable.map((map) => ({
            slug: map.slug,
            name: map.name[locale],
            activeDuty: map.activeDuty,
          }))}
          canManage={match.canManage}
          teamLabel={teamLabel}
          opponent={match.opponentName}
        />
      ) : null}

      {tab === 'prep' ? (
        <MatchPrep
          matchId={match.id}
          items={match.prep}
          pool={match.veto.pool}
          nameOf={nameOf}
          canManage={match.canManage}
          resources={resources}
        />
      ) : null}

      {tab === 'result' && leetify ? (
        <div className="space-y-5">
          <MatchResult
            matchId={match.id}
            format={match.format}
            maps={match.maps}
            pool={match.veto.pool}
            nameOf={nameOf}
            canManage={match.canManage}
            hasVetoResult={Boolean(match.veto.result)}
            leetify={leetify.candidates}
          />
          <ReportPanel
            url={url}
            report={match.report}
            reportedAt={match.reportedAt}
            canManage={match.canManage}
          />
          {leetify.candidates.state === 'ok' || match.maps.some((map) => map.leetify) ? (
            <LeetifyAttribution source={leetify.source} />
          ) : null}
        </div>
      ) : null}
    </PageContainer>
  );
}
