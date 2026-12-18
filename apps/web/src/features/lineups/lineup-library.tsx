'use client';

import {
  Badge,
  Button,
  Callout,
  EmptyState,
  Input,
  NativeSelect,
  SideBadge,
  cn,
} from '@pika-tactics/ui';
import { Flame, Plus, Search, Star } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { Link } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type { LineupSummary, Localized, MapSummary } from '@/lib/api-types';
import { GrenadeBadge, VerificationBadge } from './lineup-badges';
import { GRENADE_TYPES } from './lineup-meta';
import { LineupRadar } from './lineup-radar';

export interface LineupSpace {
  key: string;
  label: string;
  /** Base de l'API : /api/v1/users/me/lineups ou /api/v1/teams/:slug/lineups. */
  url: string;
  teamSlug: string | null;
  canCreate: boolean;
}

interface Filters {
  mapSlug: string;
  grenade: string;
  side: string;
  difficulty: string;
  verification: string;
  favorite: boolean;
  q: string;
  sort: 'updated' | 'title';
}

const EMPTY_FILTERS: Filters = {
  mapSlug: '',
  grenade: '',
  side: '',
  difficulty: '',
  verification: '',
  favorite: false,
  q: '',
  sort: 'updated',
};

function queryOf(filters: Filters): string {
  const params = new URLSearchParams();
  for (const key of ['mapSlug', 'grenade', 'side', 'difficulty', 'verification'] as const) {
    if (filters[key]) params.set(key, filters[key]);
  }
  if (filters.favorite) params.set('favorite', 'true');
  if (filters.q.trim()) params.set('q', filters.q.trim());
  if (filters.sort !== 'updated') params.set('sort', filters.sort);
  return params.toString();
}

/** Clé d'une requête : espace + filtres (le résultat affiché lui correspond-il ?). */
const requestKey = (space: string, filters: Filters) => `${space}?${queryOf(filters)}`;

export function LineupLibrary({
  spaces,
  maps,
  initialSpace,
  initialLineups,
}: {
  spaces: LineupSpace[];
  maps: MapSummary[];
  initialSpace: string;
  initialLineups: LineupSummary[];
}) {
  const t = useTranslations('lineups');
  const locale = useLocale() as keyof Localized;
  const toMessage = useErrorMessage();
  const [spaceKey, setSpaceKey] = useState(initialSpace);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [debounced, setDebounced] = useState<Filters>(EMPTY_FILTERS);
  const [result, setResult] = useState({
    key: requestKey(initialSpace, EMPTY_FILTERS),
    lineups: initialLineups,
    error: null as string | null,
  });
  const space = spaces.find((candidate) => candidate.key === spaceKey) ?? spaces[0];
  const key = space ? requestKey(space.key, debounced) : '';
  const loading = result.key !== key;
  const mapsBySlug = useMemo(() => new Map(maps.map((map) => [map.slug, map])), [maps]);

  // Saisie de recherche : requête après une courte pause.
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(filters), filters.q === debounced.q ? 0 : 250);
    return () => clearTimeout(timer);
  }, [filters, debounced.q]);

  useEffect(() => {
    if (!space || result.key === key) return;
    let cancelled = false;
    const query = queryOf(debounced);
    apiFetch<{ lineups: LineupSummary[] }>(`${space.url}${query ? `?${query}` : ''}`)
      .then((response) => {
        if (!cancelled) setResult({ key, lineups: response.lineups, error: null });
      })
      .catch((caught: unknown) => {
        if (!cancelled) setResult({ key, lineups: [], error: toMessage(caught) });
      });
    return () => {
      cancelled = true;
    };
  }, [space, key, debounced, result.key, toMessage]);

  if (!space) return null;

  const update = (patch: Partial<Filters>) => setFilters((current) => ({ ...current, ...patch }));
  const filtered = queryOf(filters) !== '';

  async function toggleFavorite(lineup: LineupSummary) {
    try {
      await apiFetch(`/api/v1/lineups/${lineup.id}/favorite`, {
        method: lineup.favorite ? 'DELETE' : 'PUT',
      });
      setResult((current) => ({
        ...current,
        lineups: current.lineups
          .map((row) => (row.id === lineup.id ? { ...row, favorite: !row.favorite } : row))
          .filter((row) => !debounced.favorite || row.favorite),
      }));
    } catch (caught) {
      setResult((current) => ({ ...current, error: toMessage(caught) }));
    }
  }

  const createHref = (slug?: string) => {
    const params = new URLSearchParams({ space: space.key });
    if (slug) params.set('map', slug);
    return `/utility/new?${params.toString()}`;
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[14rem_1fr]">
      <nav aria-label={t('spaces')} className="grid content-start gap-1">
        <p className="eyebrow px-2 pb-1">{t('spaces')}</p>
        {spaces.map((candidate) => {
          const active = candidate.key === space.key;
          return (
            <button
              key={candidate.key}
              type="button"
              aria-current={active ? 'true' : undefined}
              onClick={() => setSpaceKey(candidate.key)}
              className={cn(
                'rounded-md px-3 py-2 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-accent',
                active ? 'bg-raised text-fg' : 'text-fg-2 hover:bg-raised/60 hover:text-fg',
              )}
            >
              <span className="block truncate">{candidate.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="relative min-w-56 flex-1">
            <span className="sr-only">{t('search')}</span>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-3"
              aria-hidden
            />
            <Input
              type="search"
              value={filters.q}
              onChange={(event) => update({ q: event.target.value })}
              placeholder={t('search')}
              className="pl-9"
            />
          </label>
          {space.canCreate ? (
            <Button asChild variant="primary">
              <Link href={createHref(filters.mapSlug || undefined)}>
                <Plus aria-hidden />
                {t('new')}
              </Link>
            </Button>
          ) : null}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <FilterSelect
            label={t('filters.map')}
            value={filters.mapSlug}
            onChange={(mapSlug) => update({ mapSlug })}
            allLabel={t('filters.all')}
            options={maps.map((map) => [map.slug, map.name[locale]])}
          />
          <FilterSelect
            label={t('filters.grenade')}
            value={filters.grenade}
            onChange={(grenade) => update({ grenade })}
            allLabel={t('filters.all')}
            options={GRENADE_TYPES.map((type) => [type, t(`grenade.${type}`)])}
          />
          <FilterSelect
            label={t('filters.side')}
            value={filters.side}
            onChange={(side) => update({ side })}
            allLabel={t('filters.all')}
            options={(['T', 'CT'] as const).map((side) => [side, t(`sideLong.${side}`)])}
          />
          <FilterSelect
            label={t('filters.difficulty')}
            value={filters.difficulty}
            onChange={(difficulty) => update({ difficulty })}
            allLabel={t('filters.all')}
            options={(['EASY', 'MEDIUM', 'HARD'] as const).map((level) => [
              level,
              t(`difficulty.${level}`),
            ])}
          />
          <FilterSelect
            label={t('filters.verification')}
            value={filters.verification}
            onChange={(verification) => update({ verification })}
            allLabel={t('filters.all')}
            options={(['VERIFIED', 'UNVERIFIED', 'OUTDATED', 'BROKEN'] as const).map((state) => [
              state,
              t(`verification.${state}`),
            ])}
          />
          <label className="grid gap-1 text-xs text-fg-2">
            {t('filters.sort')}
            <NativeSelect
              value={filters.sort}
              onChange={(event) =>
                update({ sort: event.target.value === 'title' ? 'title' : 'updated' })
              }
              className="h-10 min-w-32"
            >
              <option value="updated">{t('filters.sortUpdated')}</option>
              <option value="title">{t('filters.sortTitle')}</option>
            </NativeSelect>
          </label>
          <Button
            variant={filters.favorite ? 'primary' : 'outline'}
            aria-pressed={filters.favorite}
            onClick={() => update({ favorite: !filters.favorite })}
          >
            <Star aria-hidden />
            {t('filters.favorites')}
          </Button>
          {filtered ? (
            <Button variant="ghost" onClick={() => setFilters(EMPTY_FILTERS)}>
              {t('filters.reset')}
            </Button>
          ) : null}
        </div>

        {space.teamSlug && !space.canCreate ? (
          <Callout tone="info">{t('draftsHidden')}</Callout>
        ) : null}
        {result.error ? (
          <Callout tone="danger" role="alert">
            {result.error}
          </Callout>
        ) : null}

        <p className="font-mono text-xs text-fg-2" aria-live="polite">
          {loading ? t('loading') : t('count', { count: result.lineups.length })}
        </p>

        {!loading && result.lineups.length === 0 ? (
          filtered ? (
            <p className="text-sm text-fg-2">{t('noMatch')}</p>
          ) : (
            <EmptyState
              icon={<Flame />}
              title={t('emptyTitle')}
              description={t('emptyText')}
              action={
                space.canCreate ? (
                  <Button asChild variant="primary">
                    <Link href={createHref()}>
                      <Plus aria-hidden />
                      {t('new')}
                    </Link>
                  </Button>
                ) : undefined
              }
            />
          )
        ) : (
          <ul
            className={cn(
              'grid gap-3 sm:grid-cols-2 xl:grid-cols-3',
              loading ? 'opacity-60 transition-opacity' : '',
            )}
          >
            {result.lineups.map((lineup) => {
              const map = mapsBySlug.get(lineup.mapSlug);
              return (
                <li
                  key={lineup.id}
                  className="group relative flex flex-col overflow-hidden rounded-md border border-line bg-bg-2 transition-colors hover:border-line-strong"
                >
                  <div className="relative aspect-video overflow-hidden border-b border-line bg-bg">
                    {lineup.cover ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={lineup.cover.url}
                        alt=""
                        loading="lazy"
                        className="size-full object-cover"
                      />
                    ) : map ? (
                      <LineupRadar
                        map={map}
                        grenade={lineup.grenade}
                        throwPoint={lineup.throw}
                        landing={lineup.landing}
                        floor={lineup.landing.floor}
                        labels={{ throw: t('fields.throw'), landing: t('fields.landing') }}
                        className="absolute inset-x-0 top-1/2 -translate-y-1/2"
                        compact
                      />
                    ) : null}
                    <div className="absolute left-2 top-2 flex flex-wrap gap-1">
                      <GrenadeBadge type={lineup.grenade} />
                      {lineup.side === 'BOTH' ? (
                        <Badge>{t('side.BOTH')}</Badge>
                      ) : (
                        <SideBadge side={lineup.side} />
                      )}
                    </div>
                  </div>
                  <div className="flex flex-1 flex-col gap-2 p-3">
                    <p className="eyebrow truncate">
                      {map?.name[locale] ?? lineup.mapSlug} · {t(`difficulty.${lineup.difficulty}`)}
                    </p>
                    <h3 className="font-display text-lg font-bold uppercase leading-tight tracking-wide text-fg">
                      <Link
                        href={`/utility/${lineup.id}`}
                        className="after:absolute after:inset-0 focus-visible:outline-none group-focus-within:text-accent"
                      >
                        {lineup.title}
                      </Link>
                    </h3>
                    <div className="mt-auto flex items-center justify-between gap-2">
                      <div className="flex flex-wrap gap-1">
                        <VerificationBadge lineup={lineup} />
                        {lineup.status === 'DRAFT' ? <Badge>{t('status.DRAFT')}</Badge> : null}
                      </div>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="relative z-10 size-8"
                        aria-pressed={lineup.favorite}
                        aria-label={
                          lineup.favorite ? t('actions.unfavorite') : t('actions.favorite')
                        }
                        title={lineup.favorite ? t('actions.unfavorite') : t('actions.favorite')}
                        onClick={() => void toggleFavorite(lineup)}
                      >
                        <Star
                          aria-hidden
                          className={lineup.favorite ? 'fill-accent text-accent' : ''}
                        />
                      </Button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
  allLabel,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: [string, string][];
  allLabel: string;
}) {
  return (
    <label className="grid gap-1 text-xs text-fg-2">
      {label}
      <NativeSelect
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-10 min-w-32"
      >
        <option value="">{allLabel}</option>
        {options.map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </NativeSelect>
    </label>
  );
}
