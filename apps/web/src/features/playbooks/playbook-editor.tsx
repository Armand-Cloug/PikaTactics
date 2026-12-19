'use client';

import {
  Badge,
  Button,
  Callout,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  NativeSelect,
  SideBadge,
  Textarea,
} from '@pika-tactics/ui';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ListOrdered,
  Pencil,
  Plus,
  Presentation,
  Trash2,
  X,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState, useTransition, type FormEvent } from 'react';
import { PageHeader } from '@/components/layout/page-header';
import { useErrorMessage } from '@/hooks/use-error-message';
import { Link, useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type { Localized, MapSummary, PlaybookDetail, StrategySummary } from '@/lib/api-types';
import { ProvenanceNote } from '../community/provenance-note';
import { PublishButton } from '../community/publish-dialog';
import { PlaybookLineups } from './playbook-lineups';

const MAX_ITEMS = 100;

interface Item {
  strategy: StrategySummary;
  note: string;
}

/**
 * Playbook : liste ordonnée de stratégies (préparation d'un entraînement ou
 * d'un match). Chaque modification envoie la liste complète (l'API vérifie
 * que chaque stratégie appartient au même espace).
 */
export function PlaybookEditor({
  playbook,
  maps,
  candidates,
  canShare = false,
}: {
  playbook: PlaybookDetail;
  maps: MapSummary[];
  candidates: StrategySummary[];
  /** Publication dans le Community Hub (vérifiée par l'API). */
  canShare?: boolean;
}) {
  const t = useTranslations('playbooks');
  const ts = useTranslations('strategies');
  const tc = useTranslations('common');
  const locale = useLocale() as keyof Localized;
  const router = useRouter();
  const toMessage = useErrorMessage();
  const [items, setItems] = useState<Item[]>(() =>
    playbook.items.map((item) => ({ strategy: item.strategy, note: item.note ?? '' })),
  );
  const [adding, setAdding] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const canEdit = playbook.permissions.edit;
  const mapNames = useMemo(
    () => new Map(maps.map((map) => [map.slug, map.name[locale]])),
    [maps, locale],
  );
  const available = candidates.filter(
    (candidate) => !items.some((item) => item.strategy.id === candidate.id),
  );
  const spaceLabel = playbook.space.team ? playbook.space.team.name : ts('personal');

  function save(next: Item[]) {
    const previous = items;
    setItems(next);
    setError(null);
    startTransition(async () => {
      try {
        await apiFetch(`/api/v1/playbooks/${playbook.id}`, {
          method: 'PATCH',
          json: {
            items: next.map((item) => ({
              strategyId: item.strategy.id,
              ...(item.note.trim() ? { note: item.note.trim() } : {}),
            })),
          },
        });
        router.refresh();
      } catch (caught) {
        setItems(previous);
        setError(toMessage(caught));
      }
    });
  }

  function move(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(target, 0, moved);
    save(next);
  }

  function add(event: FormEvent) {
    event.preventDefault();
    const strategy = candidates.find((candidate) => candidate.id === adding);
    if (!strategy) return;
    setAdding('');
    save([...items, { strategy, note: '' }]);
  }

  function remove() {
    setError(null);
    startTransition(async () => {
      try {
        await apiFetch(`/api/v1/playbooks/${playbook.id}`, { method: 'DELETE' });
        router.push(
          playbook.space.team ? `/playbook?space=team:${playbook.space.team.slug}` : '/playbook',
        );
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  return (
    <>
      <PageHeader
        eyebrow={`${t('title')} · ${spaceLabel}`}
        title={playbook.name}
        lead={playbook.description ?? undefined}
        actions={
          <>
            <Button asChild size="sm" variant="ghost">
              <Link
                href={
                  playbook.space.team
                    ? `/playbook?space=team:${playbook.space.team.slug}`
                    : '/playbook'
                }
              >
                <ArrowLeft aria-hidden />
                {t('back')}
              </Link>
            </Button>
            {canShare ? (
              <PublishButton kind="PLAYBOOK" sourceId={playbook.id} defaultTitle={playbook.name} />
            ) : null}
            {canEdit ? (
              <>
                <Button size="sm" variant="secondary" onClick={() => setEditOpen(true)}>
                  <Pencil aria-hidden />
                  {t('edit')}
                </Button>
                <Button size="sm" variant="danger" onClick={() => setDeleteOpen(true)}>
                  <Trash2 aria-hidden />
                  {t('delete')}
                </Button>
              </>
            ) : null}
          </>
        }
      />

      <ProvenanceNote kind="PLAYBOOK" targetId={playbook.id} />

      {error ? (
        <Callout tone="danger" role="alert">
          {error}
        </Callout>
      ) : null}
      {playbook.hiddenCount > 0 ? (
        <Callout tone="info">{t('hidden', { count: playbook.hiddenCount })}</Callout>
      ) : null}

      {canEdit ? (
        <form onSubmit={add} className="flex flex-wrap items-end gap-2">
          <Field label={t('add')} className="min-w-64 flex-1">
            {(props) => (
              <NativeSelect
                {...props}
                value={adding}
                onChange={(event) => setAdding(event.target.value)}
              >
                <option value="">{t('choose')}</option>
                {available.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {`${candidate.title} · ${mapNames.get(candidate.mapSlug) ?? candidate.mapSlug} · ${candidate.side}`}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
          <Button
            type="submit"
            variant="primary"
            disabled={!adding || pending || items.length >= MAX_ITEMS}
          >
            <Plus aria-hidden />
            {t('addSubmit')}
          </Button>
        </form>
      ) : null}

      {items.length === 0 ? (
        <EmptyState
          icon={<ListOrdered />}
          title={t('emptyItemsTitle')}
          description={canEdit ? t('emptyItemsEdit') : t('emptyItemsText')}
        />
      ) : (
        <ol aria-label={t('items')} className="grid gap-2">
          {items.map((item, index) => (
            <li
              key={item.strategy.id}
              className="grid gap-2 rounded-md border border-line bg-bg-2 p-3 sm:grid-cols-[2rem_1fr_auto] sm:items-center"
            >
              <span className="font-mono text-lg text-accent">{index + 1}</span>
              <div className="min-w-0 space-y-1">
                <p className="eyebrow truncate">
                  {mapNames.get(item.strategy.mapSlug) ?? item.strategy.mapSlug}
                </p>
                <p className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/board/${item.strategy.id}`}
                    className="truncate font-display text-lg font-bold uppercase tracking-wide text-fg hover:text-accent"
                  >
                    {item.strategy.title}
                  </Link>
                  <SideBadge side={item.strategy.side} />
                  <Badge tone={item.strategy.status === 'PUBLISHED' ? 'success' : 'neutral'}>
                    {ts(`status.${item.strategy.status}`)}
                  </Badge>
                </p>
                {canEdit ? (
                  <Input
                    aria-label={t('noteOf', { title: item.strategy.title })}
                    placeholder={t('notePlaceholder')}
                    defaultValue={item.note}
                    maxLength={200}
                    className="h-8 text-sm"
                    onBlur={(event) => {
                      const note = event.target.value;
                      if (note.trim() === item.note.trim()) return;
                      save(items.map((entry, i) => (i === index ? { ...entry, note } : entry)));
                    }}
                  />
                ) : item.note ? (
                  <p className="text-sm text-fg-2">{item.note}</p>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-1 sm:justify-end">
                <Button asChild size="sm" variant="ghost">
                  <Link href={`/briefing/${item.strategy.id}`}>
                    <Presentation aria-hidden />
                    {t('briefing')}
                  </Link>
                </Button>
                {canEdit ? (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={t('moveUp', { title: item.strategy.title })}
                      disabled={pending || index === 0}
                      onClick={() => move(index, -1)}
                    >
                      <ArrowUp aria-hidden />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={t('moveDown', { title: item.strategy.title })}
                      disabled={pending || index === items.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowDown aria-hidden />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={t('removeItem', { title: item.strategy.title })}
                      disabled={pending}
                      onClick={() => save(items.filter((_, i) => i !== index))}
                    >
                      <X aria-hidden />
                    </Button>
                  </>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      )}

      <PlaybookLineups playbook={playbook} maps={maps} />

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        {editOpen ? <EditDetails playbook={playbook} onDone={() => setEditOpen(false)} /> : null}
      </Dialog>
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent
          title={t('delete')}
          description={t('deleteConfirm', { name: playbook.name })}
          closeLabel={tc('close')}
        >
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDeleteOpen(false)}>
              {tc('cancel')}
            </Button>
            <Button variant="danger" loading={pending} onClick={remove}>
              {t('delete')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function EditDetails({ playbook, onDone }: { playbook: PlaybookDetail; onDone: () => void }) {
  const t = useTranslations('playbooks');
  const tc = useTranslations('common');
  const router = useRouter();
  const toMessage = useErrorMessage();
  const [name, setName] = useState(playbook.name);
  const [description, setDescription] = useState(playbook.description ?? '');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      try {
        await apiFetch(`/api/v1/playbooks/${playbook.id}`, {
          method: 'PATCH',
          json: { name, description: description.trim() || null },
        });
        router.refresh();
        onDone();
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  return (
    <DialogContent title={t('edit')} closeLabel={tc('close')}>
      <form onSubmit={submit} className="grid gap-4" noValidate>
        <Field label={t('name')}>
          {(props) => (
            <Input
              {...props}
              value={name}
              maxLength={60}
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </Field>
        <Field label={t('description')}>
          {(props) => (
            <Textarea
              {...props}
              value={description}
              maxLength={500}
              rows={3}
              onChange={(event) => setDescription(event.target.value)}
            />
          )}
        </Field>
        {error ? (
          <Callout tone="danger" role="alert">
            {error}
          </Callout>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onDone}>
            {tc('cancel')}
          </Button>
          <Button type="submit" variant="primary" loading={pending} disabled={!name.trim()}>
            {tc('save')}
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}
