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
import { BookOpen, Copy, Search, Share2 } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useMemo, useState, useTransition } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { Link, useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type {
  Localized,
  MapSummary,
  PlaybookSummary,
  StrategySummary,
  TeamSummary,
} from '@/lib/api-types';
import { PlaybookStrip } from '../playbooks/playbook-strip';
import { CreateStrategyDialog, type SpaceOption } from './create-strategy-dialog';
import { PublishButton } from '../community/publish-dialog';
import { ShareStrategyDialog } from './share-strategy-dialog';

export interface LibrarySpace {
  key: string;
  kind: 'personal' | 'team';
  team: Pick<TeamSummary, 'slug' | 'name' | 'tag'> | null;
  canCreate: boolean;
  /** Publication dans le Community Hub (personnel, ou propriétaire / manager de l'équipe). */
  canShare: boolean;
  strategies: StrategySummary[];
  playbooks: PlaybookSummary[];
}

export function StrategyLibrary({
  spaces,
  maps,
  initialSpace,
  now,
}: {
  spaces: LibrarySpace[];
  maps: MapSummary[];
  initialSpace: string;
  /** Horodatage de rendu serveur : dates relatives identiques au serveur et au client. */
  now: string;
}) {
  const t = useTranslations();
  const locale = useLocale() as keyof Localized;
  const format = useFormatter();
  const router = useRouter();
  const toMessage = useErrorMessage();
  const [spaceKey, setSpaceKey] = useState(
    spaces.some((space) => space.key === initialSpace) ? initialSpace : 'personal',
  );
  const [mapFilter, setMapFilter] = useState('');
  const [sideFilter, setSideFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sharing, setSharing] = useState<StrategySummary | null>(null);
  const [pending, startTransition] = useTransition();
  const shareTargets = spaces.flatMap((candidate) =>
    candidate.kind === 'team' && candidate.canCreate && candidate.team
      ? [{ slug: candidate.team.slug, name: candidate.team.name }]
      : [],
  );

  const space = spaces.find((candidate) => candidate.key === spaceKey) ?? spaces[0];
  const mapNames = useMemo(
    () => new Map(maps.map((map) => [map.slug, map.name[locale]])),
    [maps, locale],
  );
  const createSpaces: SpaceOption[] = spaces
    .filter((candidate) => candidate.canCreate)
    .map((candidate) => ({
      key: candidate.key,
      label: candidate.team ? candidate.team.name : t('strategies.personal'),
      teamSlug: candidate.team?.slug ?? null,
    }));

  if (!space) return null;
  const needle = query.trim().toLowerCase();
  const visible = space.strategies.filter(
    (strategy) =>
      (!mapFilter || strategy.mapSlug === mapFilter) &&
      (!sideFilter || strategy.side === sideFilter) &&
      (!statusFilter || strategy.status === statusFilter) &&
      (!needle ||
        strategy.title.toLowerCase().includes(needle) ||
        strategy.tags.some((tag) => tag.includes(needle))),
  );
  const usedMaps = [...new Set(space.strategies.map((strategy) => strategy.mapSlug))];

  function duplicate(strategy: StrategySummary) {
    setError(null);
    startTransition(async () => {
      try {
        const copy = await apiFetch<StrategySummary>(
          `/api/v1/strategies/${strategy.id}/duplicate`,
          {
            method: 'POST',
            json: { title: `${strategy.title} ${t('playbook.copySuffix')}`.slice(0, 80) },
          },
        );
        router.push(`/board/${copy.id}`);
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[14rem_1fr]">
      <nav aria-label={t('playbook.spaces')} className="grid content-start gap-1">
        <p className="eyebrow px-2 pb-1">{t('playbook.spaces')}</p>
        {spaces.map((candidate) => {
          const active = candidate.key === space.key;
          return (
            <button
              key={candidate.key}
              type="button"
              aria-current={active ? 'true' : undefined}
              onClick={() => setSpaceKey(candidate.key)}
              className={cn(
                'flex items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-accent',
                active ? 'bg-raised text-fg' : 'text-fg-2 hover:bg-raised/60 hover:text-fg',
              )}
            >
              <span className="truncate">
                {candidate.team ? candidate.team.name : t('strategies.personal')}
              </span>
              <span className="font-mono text-xs text-fg-3">{candidate.strategies.length}</span>
            </button>
          );
        })}
      </nav>

      <div className="min-w-0 space-y-4">
        <PlaybookStrip
          key={space.key}
          playbooks={space.playbooks}
          canCreate={space.canCreate}
          createUrl={
            space.team ? `/api/v1/teams/${space.team.slug}/playbooks` : '/api/v1/users/me/playbooks'
          }
        />
        <div className="flex flex-wrap items-end gap-3">
          <label className="relative min-w-48 flex-1">
            <span className="sr-only">{t('playbook.search')}</span>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-3"
              aria-hidden
            />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('playbook.search')}
              className="pl-9"
            />
          </label>
          <FilterSelect
            label={t('playbook.filterMap')}
            value={mapFilter}
            onChange={setMapFilter}
            allLabel={t('playbook.all')}
            options={usedMaps.map((slug) => [slug, mapNames.get(slug) ?? slug])}
          />
          <FilterSelect
            label={t('playbook.filterSide')}
            value={sideFilter}
            onChange={setSideFilter}
            allLabel={t('playbook.all')}
            options={[
              ['T', t('strategies.sideLong.T')],
              ['CT', t('strategies.sideLong.CT')],
            ]}
          />
          <FilterSelect
            label={t('playbook.filterStatus')}
            value={statusFilter}
            onChange={setStatusFilter}
            allLabel={t('playbook.all')}
            options={[
              ['DRAFT', t('strategies.status.DRAFT')],
              ['PUBLISHED', t('strategies.status.PUBLISHED')],
            ]}
          />
          {space.canCreate ? (
            <CreateStrategyDialog maps={maps} spaces={createSpaces} defaultSpace={space.key} />
          ) : null}
        </div>

        {space.kind === 'team' && !space.canCreate ? (
          <Callout tone="info">{t('playbook.draftsHidden')}</Callout>
        ) : null}
        {error ? (
          <Callout tone="danger" role="alert">
            {error}
          </Callout>
        ) : null}

        <p className="font-mono text-xs text-fg-2" aria-live="polite">
          {t('playbook.count', { count: visible.length })}
        </p>

        {space.strategies.length === 0 ? (
          <EmptyState
            icon={<BookOpen />}
            title={t('playbook.emptyTitle')}
            description={maps.length === 0 ? t('strategies.noMaps') : t('playbook.emptyText')}
            action={
              space.canCreate && maps.length > 0 ? (
                <CreateStrategyDialog maps={maps} spaces={createSpaces} defaultSpace={space.key} />
              ) : undefined
            }
          />
        ) : visible.length === 0 ? (
          <p className="text-sm text-fg-2">{t('playbook.noMatch')}</p>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {visible.map((strategy) => (
              <li
                key={strategy.id}
                className="group relative flex flex-col gap-3 rounded-md border border-line bg-bg-2 p-4 transition-colors hover:border-line-strong"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="eyebrow mb-1 truncate">
                      {mapNames.get(strategy.mapSlug) ?? strategy.mapSlug}
                    </p>
                    <h3 className="truncate font-display text-lg font-bold uppercase tracking-wide text-fg">
                      <Link
                        href={`/board/${strategy.id}`}
                        className="after:absolute after:inset-0 focus-visible:outline-none group-focus-within:text-accent"
                      >
                        {strategy.title}
                      </Link>
                    </h3>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <SideBadge side={strategy.side} />
                    <Badge tone={strategy.status === 'PUBLISHED' ? 'success' : 'neutral'}>
                      {t(`strategies.status.${strategy.status}`)}
                    </Badge>
                  </div>
                </div>
                {strategy.description ? (
                  <p className="line-clamp-2 text-sm text-fg-2">{strategy.description}</p>
                ) : null}
                {strategy.tags.length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    {strategy.tags.map((tag) => (
                      <Badge key={tag} tone="violet">
                        {tag}
                      </Badge>
                    ))}
                  </div>
                ) : null}
                <div className="mt-auto flex items-center justify-between gap-2 border-t border-line pt-3 text-xs text-fg-3">
                  <span className="truncate">
                    {t('strategies.updatedAt', {
                      date: format.relativeTime(new Date(strategy.updatedAt), new Date(now)),
                    })}
                    {strategy.updatedBy
                      ? ` · ${t('strategies.updatedBy', { name: strategy.updatedBy.name })}`
                      : ''}
                  </span>
                  <span className="relative z-10 flex shrink-0 gap-1">
                    {space.kind === 'personal' && shareTargets.length > 0 ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2"
                        onClick={() => setSharing(strategy)}
                      >
                        <Share2 aria-hidden />
                        {t('playbook.share.action')}
                      </Button>
                    ) : null}
                    {space.canShare &&
                    (space.kind === 'personal' || strategy.status === 'PUBLISHED') ? (
                      <PublishButton
                        kind="STRATEGY"
                        sourceId={strategy.id}
                        defaultTitle={strategy.title}
                        defaultTags={strategy.tags}
                        variant="ghost"
                        compact
                        className="h-7 px-2"
                      />
                    ) : null}
                    {space.canCreate ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2"
                        disabled={pending}
                        onClick={() => duplicate(strategy)}
                      >
                        <Copy aria-hidden />
                        {t('playbook.duplicate')}
                      </Button>
                    ) : null}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      {sharing ? (
        <ShareStrategyDialog
          strategy={sharing}
          teams={shareTargets}
          onClose={() => setSharing(null)}
        />
      ) : null}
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
        className="h-10 min-w-36"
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
