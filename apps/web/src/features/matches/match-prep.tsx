'use client';

import { MATCH_PREP_KINDS, type MatchPrepKind } from '@pika-tactics/validation';
import {
  Badge,
  Button,
  Callout,
  Dialog,
  DialogContent,
  DialogTrigger,
  EmptyState,
  Field,
  Input,
  NativeSelect,
  Panel,
  PanelBody,
  PanelHeader,
} from '@pika-tactics/ui';
import { ArrowDown, ArrowUp, ClipboardList, Plus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Link } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type {
  EconomyScenarioSummary,
  LineupSummary,
  MatchPrepItemView,
  PlaybookSummary,
  StrategySummary,
} from '@/lib/api-types';
import { textOrNull } from '../events/event-meta';
import { useMutation } from '../events/use-mutation';

export interface PrepResources {
  strategies: StrategySummary[];
  lineups: LineupSummary[];
  playbooks: PlaybookSummary[];
  scenarios: EconomyScenarioSummary[];
}

const HREF: Record<MatchPrepKind, string> = {
  STRATEGY: '/board',
  PLAYBOOK: '/playbook',
  LINEUP: '/utility',
  SCENARIO: '/economy',
};

/** Préparation : stratégies, playbooks, lineups et scénarios d'achat, par carte du pool. */
export function MatchPrep({
  matchId,
  items,
  pool,
  nameOf,
  canManage,
  resources,
}: {
  matchId: string;
  items: MatchPrepItemView[];
  pool: string[];
  nameOf: Record<string, string>;
  canManage: boolean;
  resources: PrepResources | null;
}) {
  const t = useTranslations('matches.prep');
  const url = `/api/v1/matches/${matchId}`;
  const { pending, error, run } = useMutation();
  const groups = [
    { key: 'general', label: t('general'), items: items.filter((item) => !item.mapSlug) },
    ...pool.map((slug) => ({
      key: slug,
      label: nameOf[slug] ?? slug,
      items: items.filter((item) => item.mapSlug === slug),
    })),
  ].filter((group) => group.items.length > 0);

  function move(id: string, delta: number) {
    const ids = items.map((item) => item.id);
    const index = ids.indexOf(id);
    const target = index + delta;
    if (index === -1 || target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target] as string, ids[index] as string];
    run(() => apiFetch(`${url}/prep/order`, { method: 'PUT', json: { ids } }));
  }

  return (
    <Panel aria-label={t('title')}>
      <PanelHeader
        title={t('title')}
        actions={
          canManage && resources ? (
            <AddPrepDialog url={url} pool={pool} nameOf={nameOf} resources={resources} />
          ) : null
        }
      />
      <PanelBody className="space-y-4" aria-busy={pending}>
        {items.length === 0 ? (
          <EmptyState
            icon={<ClipboardList />}
            title={t('emptyTitle')}
            description={canManage ? t('emptyManage') : t('emptyText')}
          />
        ) : (
          groups.map((group) => (
            <section key={group.key} aria-label={group.label} className="space-y-2">
              <h3 className="eyebrow">{group.label}</h3>
              <ul className="space-y-1.5">
                {group.items.map((item) => {
                  const index = items.indexOf(item);
                  return (
                    <li
                      key={item.id}
                      className="flex items-start gap-2 rounded-md border border-line bg-bg/40 p-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-1.5">
                          <Badge>{t(`kinds.${item.kind}`)}</Badge>
                          {item.refId ? (
                            <Link
                              href={`${HREF[item.kind]}/${item.refId}`}
                              className="text-sm font-medium text-fg hover:underline"
                            >
                              {item.title}
                            </Link>
                          ) : (
                            <span className="text-sm font-medium text-fg-2">{item.title}</span>
                          )}
                          {item.restricted ? <Badge>{t('restricted')}</Badge> : null}
                          {!item.refId && !item.restricted ? (
                            <Badge tone="danger">{t('deleted')}</Badge>
                          ) : null}
                        </p>
                        {item.note ? <p className="mt-1 text-sm text-fg-2">{item.note}</p> : null}
                      </div>
                      {canManage ? (
                        <div className="flex shrink-0 gap-1">
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={t('moveUp', { title: item.title })}
                            disabled={pending || index === 0}
                            onClick={() => move(item.id, -1)}
                          >
                            <ArrowUp aria-hidden />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={t('moveDown', { title: item.title })}
                            disabled={pending || index === items.length - 1}
                            onClick={() => move(item.id, 1)}
                          >
                            <ArrowDown aria-hidden />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={t('remove', { title: item.title })}
                            disabled={pending}
                            onClick={() =>
                              run(() => apiFetch(`${url}/prep/${item.id}`, { method: 'DELETE' }))
                            }
                          >
                            <Trash2 aria-hidden />
                          </Button>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
        {error ? (
          <Callout tone="danger" role="alert">
            {error}
          </Callout>
        ) : null}
      </PanelBody>
    </Panel>
  );
}

function AddPrepDialog({
  url,
  pool,
  nameOf,
  resources,
}: {
  url: string;
  pool: string[];
  nameOf: Record<string, string>;
  resources: PrepResources;
}) {
  const t = useTranslations('matches.prep');
  const tc = useTranslations('common');
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<MatchPrepKind>('STRATEGY');
  const [refId, setRefId] = useState('');
  const [mapSlug, setMapSlug] = useState('');
  const [note, setNote] = useState('');
  const { pending, error, run } = useMutation();
  const inPool = (slug: string) => pool.includes(slug);
  const options =
    kind === 'STRATEGY'
      ? resources.strategies
          .filter((entry) => !mapSlug || entry.mapSlug === mapSlug)
          .map((entry) => ({
            id: entry.id,
            label: `${entry.title} · ${entry.side}`,
            map: entry.mapSlug,
          }))
      : kind === 'LINEUP'
        ? resources.lineups
            .filter((entry) => !mapSlug || entry.mapSlug === mapSlug)
            .map((entry) => ({ id: entry.id, label: entry.title, map: entry.mapSlug }))
        : kind === 'PLAYBOOK'
          ? resources.playbooks.map((entry) => ({ id: entry.id, label: entry.name, map: null }))
          : resources.scenarios.map((entry) => ({ id: entry.id, label: entry.title, map: null }));

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setRefId('');
          setNote('');
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="primary" size="sm">
          <Plus aria-hidden />
          {t('add')}
        </Button>
      </DialogTrigger>
      <DialogContent title={t('add')} description={t('addHint')} closeLabel={tc('close')}>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const chosen = options.find((option) => option.id === refId);
            const map = mapSlug || (chosen?.map && inPool(chosen.map) ? chosen.map : null);
            run(
              () =>
                apiFetch(`${url}/prep`, {
                  method: 'POST',
                  json: { kind, refId, mapSlug: map, note: textOrNull(note) },
                }),
              { onDone: () => setOpen(false) },
            );
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('kind')}>
              {(props) => (
                <NativeSelect
                  {...props}
                  value={kind}
                  onChange={(event) => {
                    setKind(event.target.value as MatchPrepKind);
                    setRefId('');
                  }}
                >
                  {MATCH_PREP_KINDS.map((value) => (
                    <option key={value} value={value}>
                      {t(`kinds.${value}`)}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
            <Field label={t('map')}>
              {(props) => (
                <NativeSelect
                  {...props}
                  value={mapSlug}
                  onChange={(event) => {
                    setMapSlug(event.target.value);
                    setRefId('');
                  }}
                >
                  <option value="">{t('general')}</option>
                  {pool.map((slug) => (
                    <option key={slug} value={slug}>
                      {nameOf[slug] ?? slug}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
          </div>
          {options.length === 0 ? (
            <Callout tone="info">{t('noResource')}</Callout>
          ) : (
            <Field label={t('resource')}>
              {(props) => (
                <NativeSelect
                  {...props}
                  required
                  value={refId}
                  onChange={(event) => setRefId(event.target.value)}
                >
                  <option value="" disabled>
                    {t('chooseResource')}
                  </option>
                  {options.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
          )}
          <Field label={t('note')}>
            {(props) => (
              <Input
                {...props}
                maxLength={300}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            )}
          </Field>
          {error ? (
            <Callout tone="danger" role="alert">
              {error}
            </Callout>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              {tc('cancel')}
            </Button>
            <Button type="submit" variant="primary" disabled={pending || !refId}>
              {t('add')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
