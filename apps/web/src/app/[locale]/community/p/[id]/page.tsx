import type { Locale } from '@pika-tactics/types';
import { Avatar, Badge, Callout } from '@pika-tactics/ui';
import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import { PageContainer } from '@/components/layout/page-header';
import { CommentsSection } from '@/features/community/comments-section';
import { PublicationActions, type DuplicateSpace } from '@/features/community/publication-actions';
import { KIND_ICON } from '@/features/community/publication-card';
import { PublicationManage } from '@/features/community/publication-manage';
import { SnapshotLineup } from '@/features/community/snapshot-lineup';
import { SnapshotPlaybook } from '@/features/community/snapshot-playbook';
import { SnapshotQuiz } from '@/features/community/snapshot-quiz';
import { SnapshotStrategy } from '@/features/community/snapshot-strategy';
import { enterLocale } from '@/i18n/locale';
import { Link } from '@/i18n/navigation';
import { apiServerFetch, getCurrentUser } from '@/lib/api-server';
import type { PublicationDetail, TeamSummary } from '@/lib/api-types';
import { loadMapDetails, loadPublication, readShareToken } from '@/lib/community-server';

type Props = {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ k?: string | string[] }>;
};

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { id } = await params;
  const token = readShareToken((await searchParams).k);
  const { publication } = await loadPublication(id, token);
  return {
    title: publication.title,
    description: publication.summary ?? undefined,
    // Lien privé : jamais indexé.
    robots: publication.visibility === 'LINK' ? { index: false, follow: false } : undefined,
    referrer: 'no-referrer',
  };
}

function snapshotMaps(publication: PublicationDetail): string[] {
  const snapshot = publication.snapshot;
  switch (snapshot.kind) {
    case 'STRATEGY':
      return [snapshot.strategy.mapSlug];
    case 'LINEUP':
      return [snapshot.lineup.mapSlug];
    case 'PLAYBOOK':
      return [
        ...snapshot.playbook.strategies.map((item) => item.strategy.mapSlug),
        ...snapshot.playbook.lineups.map((item) => item.lineup.mapSlug),
      ];
    case 'EXERCISE':
      return snapshot.exercise.mapSlug ? [snapshot.exercise.mapSlug] : [];
    case 'QUIZ':
      return snapshot.quiz.questions.flatMap((question) =>
        'mapSlug' in question.content ? [question.content.mapSlug] : [],
      );
  }
}

/** Espaces de destination d'une copie (droits vérifiés à nouveau par l'API). */
async function duplicateSpaces(
  publication: PublicationDetail,
  authenticated: boolean,
): Promise<DuplicateSpace[]> {
  if (!authenticated) return [];
  const { teams } = await apiServerFetch<{ teams: TeamSummary[] }>('/api/v1/teams');
  const permission =
    publication.kind === 'EXERCISE' || publication.kind === 'QUIZ'
      ? 'team.training.manage'
      : 'team.strategies.edit';
  return [
    ...(publication.kind === 'EXERCISE'
      ? []
      : [{ key: 'personal', label: null, target: { kind: 'personal' as const } }]),
    ...teams
      .filter((team) => team.myPermissions.includes(permission))
      .map((team) => ({
        key: `team:${team.slug}`,
        label: team.name,
        target: { kind: 'team' as const, slug: team.slug },
      })),
  ];
}

export default async function PublicationPage({ params, searchParams }: Props) {
  const { id } = await params;
  const locale = (await enterLocale(params)) as Locale;
  const token = readShareToken((await searchParams).k);
  const [{ publication, comments }, user, t, te, format] = await Promise.all([
    loadPublication(id, token),
    getCurrentUser().catch(() => null),
    getTranslations('community'),
    getTranslations('training.exercises'),
    getFormatter(),
  ]);
  const [maps, spaces] = await Promise.all([
    loadMapDetails(snapshotMaps(publication)),
    duplicateSpaces(publication, Boolean(user)),
  ]);
  const snapshot = publication.snapshot;
  const strategyMap = snapshot.kind === 'STRATEGY' ? maps[snapshot.strategy.mapSlug] : undefined;
  const Icon = KIND_ICON[publication.kind];
  const author = publication.author;
  return (
    <PageContainer>
      <div className="grid gap-3 border-b border-line pb-5">
        <p className="eyebrow flex items-center gap-2">
          <Link href="/community" className="hover:text-fg">
            {t('title')}
          </Link>
          <span aria-hidden>/</span>
          <Icon aria-hidden className="size-3.5" />
          {t(`kind.${publication.kind}`)}
        </p>
        <h1 className="font-display text-3xl font-extrabold uppercase leading-none tracking-wide text-fg sm:text-4xl">
          {publication.title}
        </h1>
        {publication.summary ? <p className="max-w-3xl text-fg-2">{publication.summary}</p> : null}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-fg-2">
          {author ? (
            <Link
              href={`/community/authors/${author.id}`}
              className="inline-flex items-center gap-2 hover:text-fg"
            >
              <Avatar src={author.avatarUrl} name={author.name} size={24} />
              {author.name}
            </Link>
          ) : (
            <span>{t('formerAuthor')}</span>
          )}
          {publication.team ? (
            <span>
              · {publication.team.name}
              {publication.team.tag ? ` [${publication.team.tag}]` : ''}
            </span>
          ) : null}
          <span>· {format.dateTime(new Date(publication.publishedAt), { dateStyle: 'long' })}</span>
          {publication.contentVersion > 1 ? (
            <span>
              ·{' '}
              {t('updatedVersion', {
                version: publication.contentVersion,
                date: format.dateTime(new Date(publication.contentUpdatedAt), {
                  dateStyle: 'medium',
                }),
              })}
            </span>
          ) : null}
          <Badge>{publication.language.toUpperCase()}</Badge>
          {publication.visibility === 'LINK' ? <Badge>{t('visibility.LINK')}</Badge> : null}
        </div>
        {publication.tags.length > 0 ? (
          <ul className="flex flex-wrap gap-1" aria-label={t('tags')}>
            {publication.tags.map((tag) => (
              <li key={tag}>
                {publication.visibility === 'PUBLIC' ? (
                  <Link href={`/community?tag=${encodeURIComponent(tag)}`}>
                    <Badge tone="violet">{tag}</Badge>
                  </Link>
                ) : (
                  <Badge tone="violet">{tag}</Badge>
                )}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {publication.viewer.viaLink ? <Callout tone="info">{t('viaLink')}</Callout> : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem] xl:grid-rows-[auto_1fr]">
        <div className="grid min-w-0 content-start gap-6">
          {snapshot.kind === 'STRATEGY' ? (
            <div className="grid gap-3">
              {snapshot.strategy.description ? (
                <p className="whitespace-pre-line text-fg-2">{snapshot.strategy.description}</p>
              ) : null}
              {strategyMap ? (
                <SnapshotStrategy strategy={snapshot.strategy} map={strategyMap} locale={locale} />
              ) : (
                <Callout tone="warning">{t('snapshot.mapUnavailable')}</Callout>
              )}
            </div>
          ) : null}
          {snapshot.kind === 'LINEUP' ? (
            <SnapshotLineup
              lineup={snapshot.lineup}
              map={maps[snapshot.lineup.mapSlug] ?? null}
              media={publication.media}
              locale={locale}
            />
          ) : null}
          {snapshot.kind === 'PLAYBOOK' ? (
            <SnapshotPlaybook
              playbook={snapshot.playbook}
              maps={maps}
              media={publication.media}
              locale={locale}
            />
          ) : null}
          {snapshot.kind === 'EXERCISE' ? (
            <div className="grid gap-3 rounded-md border border-line bg-bg-2 p-5">
              <div className="flex flex-wrap items-center gap-2 text-sm text-fg-2">
                <Badge tone="accent">{te(`categories.${snapshot.exercise.category}`)}</Badge>
                {snapshot.exercise.durationMinutes ? (
                  <span>
                    {t('snapshot.duration', { minutes: snapshot.exercise.durationMinutes })}
                  </span>
                ) : null}
                {snapshot.exercise.mapSlug ? (
                  <span>
                    · {maps[snapshot.exercise.mapSlug]?.name[locale] ?? snapshot.exercise.mapSlug}
                  </span>
                ) : null}
              </div>
              {snapshot.exercise.description ? (
                <p className="whitespace-pre-line text-fg">{snapshot.exercise.description}</p>
              ) : (
                <p className="text-fg-3">{t('snapshot.noDescription')}</p>
              )}
            </div>
          ) : null}
          {snapshot.kind === 'QUIZ' ? <SnapshotQuiz quiz={snapshot.quiz} maps={maps} /> : null}
        </div>
        {/* Mobile : contenu, actions puis commentaires ; desktop : actions en colonne. */}
        <aside className="grid content-start gap-4 xl:col-start-2 xl:row-span-2 xl:row-start-1">
          <PublicationActions publication={publication} token={token} spaces={spaces} />
          <PublicationManage publication={publication} />
          <p className="text-xs text-fg-3">{t('snapshotNote')}</p>
        </aside>
        <div className="min-w-0 xl:col-start-1">
          <CommentsSection
            publicationId={publication.id}
            token={token}
            initial={comments}
            blocked={publication.viewer.commentBlocked}
            viewerId={user?.id ?? null}
          />
        </div>
      </div>
    </PageContainer>
  );
}
