import { Button, Input, NativeSelect } from '@pika-tactics/ui';
import { Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { Localized, MapSummary } from '@/lib/api-types';
import type { CatalogueQuery } from '@/lib/community-server';

const KINDS = ['STRATEGY', 'PLAYBOOK', 'LINEUP', 'EXERCISE', 'QUIZ'] as const;
const SORTS = ['recent', 'top', 'copies', 'favorites'] as const;
const GRENADES = ['SMOKE', 'FLASH', 'HE', 'MOLOTOV', 'INCENDIARY', 'DECOY'] as const;

/** Filtres du catalogue : formulaire GET (fonctionne sans JavaScript, URL partageable). */
export function CatalogueFilters({
  query,
  maps,
  locale,
  action,
}: {
  query: CatalogueQuery;
  maps: MapSummary[];
  locale: keyof Localized;
  action: string;
}) {
  const t = useTranslations('community.filters');
  const tk = useTranslations('community.kind');
  const tg = useTranslations('lineups.grenade');
  const select = (name: keyof CatalogueQuery, label: string, options: [string, string][]) => (
    <label className="grid gap-1 text-xs text-fg-2">
      {label}
      <NativeSelect name={name} defaultValue={query[name] ?? ''} className="h-9">
        <option value="">{t('any')}</option>
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </NativeSelect>
    </label>
  );
  return (
    <form
      method="get"
      action={action}
      role="search"
      aria-label={t('label')}
      className="grid gap-3 rounded-md border border-line bg-bg-2 p-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(5,minmax(0,1fr))_auto]"
    >
      <label className="grid gap-1 text-xs text-fg-2 sm:col-span-2 lg:col-span-1">
        {t('search')}
        <Input
          name="q"
          defaultValue={query.q ?? ''}
          maxLength={80}
          className="h-9"
          placeholder={t('searchPlaceholder')}
        />
      </label>
      {select(
        'kind',
        t('kind'),
        KINDS.map((kind) => [kind, tk(kind)]),
      )}
      {select(
        'mapSlug',
        t('map'),
        maps.map((map) => [map.slug, map.name[locale]]),
      )}
      {select('side', t('side'), [
        ['T', 'T'],
        ['CT', 'CT'],
      ])}
      {select(
        'grenade',
        t('grenade'),
        GRENADES.map((grenade) => [grenade, tg(grenade)]),
      )}
      <label className="grid gap-1 text-xs text-fg-2">
        {t('sort')}
        <NativeSelect name="sort" defaultValue={query.sort ?? 'recent'} className="h-9">
          {SORTS.map((sort) => (
            <option key={sort} value={sort}>
              {t(`sorts.${sort}`)}
            </option>
          ))}
        </NativeSelect>
      </label>
      <div className="flex items-end gap-2">
        {query.language ? <input type="hidden" name="language" value={query.language} /> : null}
        {query.tag ? <input type="hidden" name="tag" value={query.tag} /> : null}
        <Button type="submit" variant="primary" className="h-9 w-full lg:w-auto">
          <Search aria-hidden />
          {t('apply')}
        </Button>
      </div>
    </form>
  );
}
