import { Button, EmptyState } from '@pika-tactics/ui';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { CatalogueFilters } from '@/features/community/catalogue-filters';
import { CommunityNav } from '@/features/community/community-nav';
import { PublicationCard } from '@/features/community/publication-card';
import { enterLocale } from '@/i18n/locale';
import { Link } from '@/i18n/navigation';
import { apiServerFetch, getCurrentUser } from '@/lib/api-server';
import type { Localized, MapSummary } from '@/lib/api-types';
import { loadCatalogue, readCatalogueQuery } from '@/lib/community-server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('community');
  return { title: t('title'), description: t('lead') };
}

export default async function CommunityPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const locale = (await enterLocale(params)) as keyof Localized;
  const query = readCatalogueQuery(await searchParams);
  const [t, user, catalogue, { maps }] = await Promise.all([
    getTranslations('community'),
    getCurrentUser().catch(() => null),
    loadCatalogue(query),
    apiServerFetch<{ maps: MapSummary[] }>('/api/v1/maps'),
  ]);
  const mapNames = new Map(maps.map((map) => [map.slug, map.name[locale]]));
  const page = catalogue?.page ?? 1;
  const pages = catalogue ? Math.max(1, Math.ceil(catalogue.total / catalogue.pageSize)) : 1;
  const pageHref = (target: number) => {
    const next = new URLSearchParams({ ...query, page: String(target) });
    return `/community?${next}`;
  };
  const filtered = Object.keys(query).some((key) => key !== 'page' && key !== 'sort');
  return (
    <PageContainer>
      <PageHeader eyebrow={t('eyebrow')} title={t('title')} lead={t('lead')} />
      <CommunityNav current="catalogue" authenticated={Boolean(user)} />
      <CatalogueFilters query={query} maps={maps} locale={locale} action={`/${locale}/community`} />
      {query.sort === 'top' ? <p className="text-xs text-fg-3">{t('topHint')}</p> : null}
      {query.tag ? (
        <p className="text-sm text-fg-2">
          {t('taggedWith', { tag: query.tag })}{' '}
          <Link href="/community" className="text-accent hover:underline">
            {t('clearFilters')}
          </Link>
        </p>
      ) : null}
      {!catalogue || catalogue.publications.length === 0 ? (
        <EmptyState
          title={filtered ? t('noMatchTitle') : t('emptyTitle')}
          description={filtered ? t('noMatchText') : t('emptyText')}
        />
      ) : (
        <>
          <p className="text-sm text-fg-2" aria-live="polite">
            {t('count', { count: catalogue.total })}
          </p>
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {catalogue.publications.map((publication) => (
              <li key={publication.id} className="grid">
                <PublicationCard
                  publication={publication}
                  mapName={publication.mapSlug ? mapNames.get(publication.mapSlug) : null}
                />
              </li>
            ))}
          </ul>
          {pages > 1 ? (
            <nav aria-label={t('pagination')} className="flex items-center justify-center gap-2">
              {page > 1 ? (
                <Button asChild variant="ghost" size="sm">
                  <Link href={pageHref(page - 1)}>{t('previous')}</Link>
                </Button>
              ) : null}
              <span className="font-mono text-sm text-fg-2">
                {page} / {pages}
              </span>
              {page < pages ? (
                <Button asChild variant="ghost" size="sm">
                  <Link href={pageHref(page + 1)}>{t('next')}</Link>
                </Button>
              ) : null}
            </nav>
          ) : null}
        </>
      )}
    </PageContainer>
  );
}
