import { Avatar, EmptyState } from '@pika-tactics/ui';
import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import { PageContainer } from '@/components/layout/page-header';
import { PublicationCard } from '@/features/community/publication-card';
import { ReportButton } from '@/features/community/report-dialog';
import { enterLocale } from '@/i18n/locale';
import { apiServerFetch, getCurrentUser } from '@/lib/api-server';
import type { Localized, MapSummary } from '@/lib/api-types';
import { loadAuthor } from '@/lib/community-server';

type Props = { params: Promise<{ locale: string; id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const profile = await loadAuthor(id);
  return { title: profile.author.name };
}

/** Profil public d'un auteur : bio selon ses réglages de visibilité, publications publiques. */
export default async function AuthorPage({ params }: Props) {
  const { id } = await params;
  const locale = (await enterLocale(params)) as keyof Localized;
  const [profile, user, t, format, { maps }] = await Promise.all([
    loadAuthor(id),
    getCurrentUser().catch(() => null),
    getTranslations('community.author'),
    getFormatter(),
    apiServerFetch<{ maps: MapSummary[] }>('/api/v1/maps'),
  ]);
  const mapNames = new Map(maps.map((map) => [map.slug, map.name[locale]]));
  const { author } = profile;
  return (
    <PageContainer>
      <div className="flex flex-wrap items-center gap-4 border-b border-line pb-5">
        <Avatar src={author.avatarUrl} name={author.name} size={64} />
        <div className="min-w-0 flex-1">
          <p className="eyebrow">{t('eyebrow')}</p>
          <h1 className="font-display text-3xl font-extrabold uppercase tracking-wide text-fg">
            {author.name}
          </h1>
          {author.memberSince ? (
            <p className="text-sm text-fg-2">
              {t('memberSince', {
                date: format.dateTime(new Date(author.memberSince), { dateStyle: 'long' }),
              })}
            </p>
          ) : null}
        </div>
        {user && user.id !== author.id ? (
          <ReportButton target={{ type: 'USER', id: author.id }} label={t('report')} />
        ) : null}
      </div>
      {author.bio ? <p className="max-w-3xl whitespace-pre-line text-fg-2">{author.bio}</p> : null}
      <h2 className="font-display text-2xl font-bold uppercase tracking-wide">
        {t('publications', { count: profile.publications.length })}
      </h2>
      {profile.publications.length === 0 ? (
        <EmptyState title={t('emptyTitle')} />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {profile.publications.map((publication) => (
            <li key={publication.id} className="grid">
              <PublicationCard
                publication={publication}
                mapName={publication.mapSlug ? mapNames.get(publication.mapSlug) : null}
              />
            </li>
          ))}
        </ul>
      )}
    </PageContainer>
  );
}
