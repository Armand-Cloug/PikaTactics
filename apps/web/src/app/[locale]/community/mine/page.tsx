import { Badge, EmptyState } from '@pika-tactics/ui';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { CommunityNav } from '@/features/community/community-nav';
import { PublicationCard } from '@/features/community/publication-card';
import { enterLocale } from '@/i18n/locale';
import { redirect } from '@/i18n/navigation';
import { apiServerFetch, getCurrentUser } from '@/lib/api-server';
import type { Localized, MapSummary } from '@/lib/api-types';
import { loadMine } from '@/lib/community-server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('community.mine');
  return { title: t('title') };
}

export default async function MinePage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = (await enterLocale(params)) as keyof Localized;
  const user = await getCurrentUser().catch(() => null);
  if (!user) return redirect({ href: '/login', locale });
  const [t, tc, { publications, favorites }, { maps }] = await Promise.all([
    getTranslations('community.mine'),
    getTranslations('community'),
    loadMine(),
    apiServerFetch<{ maps: MapSummary[] }>('/api/v1/maps'),
  ]);
  const mapNames = new Map(maps.map((map) => [map.slug, map.name[locale]]));
  return (
    <PageContainer>
      <PageHeader eyebrow={tc('eyebrow')} title={t('title')} lead={t('lead')} />
      <CommunityNav current="mine" authenticated />
      <section aria-labelledby="mine-publications" className="grid gap-3">
        <h2
          id="mine-publications"
          className="font-display text-2xl font-bold uppercase tracking-wide"
        >
          {t('publications', { count: publications.length })}
        </h2>
        {publications.length === 0 ? (
          <EmptyState title={t('emptyTitle')} description={t('emptyText')} />
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {publications.map((publication) => (
              <li key={publication.id} className="grid">
                <PublicationCard
                  publication={publication}
                  mapName={publication.mapSlug ? mapNames.get(publication.mapSlug) : null}
                  footer={
                    <div className="flex flex-wrap gap-1 text-xs">
                      {publication.teamSlug ? (
                        <Badge>{t('team')}</Badge>
                      ) : (
                        <Badge>{t('personal')}</Badge>
                      )}
                      {publication.sourceDeleted ? <Badge>{t('sourceDeleted')}</Badge> : null}
                      {publication.openReportCount > 0 ? (
                        <Badge tone="danger">
                          {t('reports', { count: publication.openReportCount })}
                        </Badge>
                      ) : null}
                      {publication.hiddenReason ? (
                        <span className="text-red-300">
                          {t('hiddenReason', { reason: publication.hiddenReason })}
                        </span>
                      ) : null}
                    </div>
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="mine-favorites" className="grid gap-3">
        <h2 id="mine-favorites" className="font-display text-2xl font-bold uppercase tracking-wide">
          {t('favorites', { count: favorites.length })}
        </h2>
        {favorites.length === 0 ? (
          <EmptyState title={t('noFavorites')} />
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {favorites.map((publication) => (
              <li key={publication.id} className="grid">
                <PublicationCard
                  publication={publication}
                  mapName={publication.mapSlug ? mapNames.get(publication.mapSlug) : null}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </PageContainer>
  );
}
