'use client';

import {
  TRAINING_ITEM_KINDS,
  TRAINING_ITEM_STATUSES,
  type TrainingItemKind,
  type TrainingItemStatus,
} from '@pika-tactics/validation';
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
  SideBadge,
  Textarea,
} from '@pika-tactics/ui';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Dumbbell,
  Flame,
  ListPlus,
  Map as MapIcon,
  NotebookPen,
  Plus,
  Trash2,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Link } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type {
  LineupSummary,
  PlaybookSummary,
  StrategySummary,
  TrainingExerciseView,
  TrainingItemView,
} from '@/lib/api-types';
import { ITEM_STATUS_TONE, textOrNull } from '../events/event-meta';
import { useMutation } from '../events/use-mutation';

const KIND_ICON = {
  STRATEGY: MapIcon,
  LINEUP: Flame,
  PLAYBOOK: BookOpen,
  EXERCISE: Dumbbell,
  FREE: NotebookPen,
} as const;

export interface PlanResources {
  strategies: StrategySummary[];
  lineups: LineupSummary[];
  playbooks: PlaybookSummary[];
  exercises: TrainingExerciseView[];
}

function itemHref(item: TrainingItemView, team: string): string | null {
  if (item.strategy) return `/board/${item.strategy.id}`;
  if (item.lineup) return `/utility/${item.lineup.id}`;
  if (item.playbook) return `/playbook/${item.playbook.id}`;
  if (item.exercise) return `/training/exercises?team=${team}`;
  return null;
}

/** Plan de séance : déroulé ordonné, statut et évaluation de chaque élément (encadrement). */
export function SessionPlan({
  sessionId,
  team,
  items,
  canManage,
  resources,
}: {
  sessionId: string;
  team: string;
  items: TrainingItemView[];
  canManage: boolean;
  resources: PlanResources | null;
}) {
  const t = useTranslations('training.plan');
  const url = `/api/v1/training-sessions/${sessionId}`;
  const { pending, error, run } = useMutation();
  const total = items.reduce((sum, item) => sum + (item.durationMinutes ?? 0), 0);

  function move(index: number, delta: number) {
    const ids = items.map((item) => item.id);
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target] as string, ids[index] as string];
    run(() => apiFetch(`${url}/items/order`, { method: 'PUT', json: { ids } }));
  }

  return (
    <Panel aria-label={t('title')}>
      <PanelHeader
        title={t('title')}
        actions={
          canManage && resources ? (
            <div className="flex flex-wrap justify-end gap-2">
              <FromPlaybookDialog url={url} playbooks={resources.playbooks} />
              <AddItemDialog url={url} resources={resources} />
            </div>
          ) : null
        }
      />
      <PanelBody className="space-y-3" aria-busy={pending}>
        {items.length === 0 ? (
          <EmptyState
            icon={<ListPlus />}
            title={t('emptyTitle')}
            description={canManage ? t('emptyManage') : t('emptyText')}
          />
        ) : (
          <>
            <p className="font-mono text-xs text-fg-2">
              {t('summary', {
                count: items.length,
                done: items.filter((item) => item.status === 'DONE').length,
                minutes: total,
              })}
            </p>
            <ol className="space-y-2">
              {items.map((item, index) => {
                const Icon = KIND_ICON[item.kind];
                const href = itemHref(item, team);
                return (
                  <li key={item.id} className="rounded-md border border-line bg-bg/40 p-3">
                    <div className="flex flex-wrap items-start gap-3">
                      <span className="grid size-8 shrink-0 place-items-center rounded-sm border border-line-strong bg-raised font-mono text-xs text-fg-2">
                        {index + 1}
                      </span>
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="flex flex-wrap items-center gap-1.5">
                          <Icon className="size-4 shrink-0 text-fg-3" aria-hidden />
                          <span className="sr-only">{t(`kinds.${item.kind}`)} :</span>
                          {href ? (
                            <Link
                              href={href}
                              className="font-medium text-fg underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-accent"
                            >
                              {item.title}
                            </Link>
                          ) : (
                            <span className="font-medium text-fg">{item.title}</span>
                          )}
                          {item.strategy ? <SideBadge side={item.strategy.side} /> : null}
                          {item.restricted ? <Badge>{t('restricted')}</Badge> : null}
                          {item.kind !== 'FREE' && !href && !item.restricted ? (
                            <Badge tone="danger">{t('deleted')}</Badge>
                          ) : null}
                        </p>
                        <p className="flex flex-wrap gap-x-3 font-mono text-xs text-fg-3">
                          {item.durationMinutes ? (
                            <span>{t('minutes', { minutes: item.durationMinutes })}</span>
                          ) : null}
                          {item.strategy ? <span>{item.strategy.mapSlug}</span> : null}
                          {item.lineup ? <span>{item.lineup.mapSlug}</span> : null}
                        </p>
                        {item.instructions ? (
                          <p className="whitespace-pre-line text-sm text-fg-2">
                            {item.instructions}
                          </p>
                        ) : null}
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <Badge tone={ITEM_STATUS_TONE[item.status]}>
                            {t(`statuses.${item.status}`)}
                          </Badge>
                          {item.rating ? (
                            <Badge tone="accent">{t('rated', { rating: item.rating })}</Badge>
                          ) : null}
                          {item.ratingNote ? (
                            <span className="text-xs text-fg-2">{item.ratingNote}</span>
                          ) : null}
                        </div>
                      </div>
                      {canManage ? (
                        <div className="flex shrink-0 basis-full justify-end gap-1 border-t border-line pt-2 sm:basis-auto sm:border-0 sm:pt-0">
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={t('moveUp', { title: item.title })}
                            disabled={pending || index === 0}
                            onClick={() => move(index, -1)}
                          >
                            <ArrowUp aria-hidden />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={t('moveDown', { title: item.title })}
                            disabled={pending || index === items.length - 1}
                            onClick={() => move(index, 1)}
                          >
                            <ArrowDown aria-hidden />
                          </Button>
                          <EvaluateItemDialog url={url} item={item} />
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={t('remove', { title: item.title })}
                            disabled={pending}
                            onClick={() =>
                              run(() => apiFetch(`${url}/items/${item.id}`, { method: 'DELETE' }))
                            }
                          >
                            <Trash2 aria-hidden />
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          </>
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

function AddItemDialog({ url, resources }: { url: string; resources: PlanResources }) {
  const t = useTranslations('training.plan');
  const tc = useTranslations('common');
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<TrainingItemKind>('STRATEGY');
  const [refId, setRefId] = useState('');
  const [title, setTitle] = useState('');
  const [duration, setDuration] = useState('');
  const [instructions, setInstructions] = useState('');
  const { pending, error, run } = useMutation();

  const options: { id: string; label: string }[] =
    kind === 'STRATEGY'
      ? resources.strategies.map((entry) => ({
          id: entry.id,
          label: `${entry.title} · ${entry.mapSlug} · ${entry.side}`,
        }))
      : kind === 'LINEUP'
        ? resources.lineups.map((entry) => ({
            id: entry.id,
            label: `${entry.title} · ${entry.mapSlug}`,
          }))
        : kind === 'PLAYBOOK'
          ? resources.playbooks.map((entry) => ({ id: entry.id, label: entry.name }))
          : kind === 'EXERCISE'
            ? resources.exercises.map((entry) => ({ id: entry.id, label: entry.title }))
            : [];

  function reset() {
    setRefId('');
    setTitle('');
    setDuration('');
    setInstructions('');
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) reset();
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
            const minutes = duration ? Number(duration) : null;
            run(
              () =>
                apiFetch(`${url}/items`, {
                  method: 'POST',
                  json: {
                    kind,
                    ...(kind === 'FREE' ? { title: title.trim() } : { refId }),
                    durationMinutes: minutes,
                    instructions: textOrNull(instructions),
                  },
                }),
              { onDone: () => setOpen(false) },
            );
          }}
        >
          <Field label={t('kind')}>
            {(props) => (
              <NativeSelect
                {...props}
                value={kind}
                onChange={(event) => {
                  setKind(event.target.value as TrainingItemKind);
                  setRefId('');
                }}
              >
                {TRAINING_ITEM_KINDS.map((value) => (
                  <option key={value} value={value}>
                    {t(`kinds.${value}`)}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
          {kind === 'FREE' ? (
            <Field label={t('itemTitle')}>
              {(props) => (
                <Input
                  {...props}
                  required
                  minLength={2}
                  maxLength={80}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                />
              )}
            </Field>
          ) : options.length === 0 ? (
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
          <Field label={t('duration')}>
            {(props) => (
              <Input
                {...props}
                type="number"
                min={1}
                max={240}
                inputMode="numeric"
                value={duration}
                onChange={(event) => setDuration(event.target.value)}
              />
            )}
          </Field>
          <Field label={t('instructions')}>
            {(props) => (
              <Textarea
                {...props}
                maxLength={1000}
                value={instructions}
                onChange={(event) => setInstructions(event.target.value)}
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
            <Button
              type="submit"
              variant="primary"
              disabled={pending || (kind === 'FREE' ? title.trim().length < 2 : !refId)}
            >
              {t('add')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function FromPlaybookDialog({ url, playbooks }: { url: string; playbooks: PlaybookSummary[] }) {
  const t = useTranslations('training.plan');
  const tc = useTranslations('common');
  const [open, setOpen] = useState(false);
  const [playbookId, setPlaybookId] = useState('');
  const { pending, error, run } = useMutation();
  if (playbooks.length === 0) return null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm">
          <BookOpen aria-hidden />
          {t('fromPlaybook')}
        </Button>
      </DialogTrigger>
      <DialogContent
        title={t('fromPlaybook')}
        description={t('fromPlaybookHint')}
        closeLabel={tc('close')}
      >
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            run(
              () =>
                apiFetch(`${url}/items/from-playbook`, { method: 'POST', json: { playbookId } }),
              { onDone: () => setOpen(false) },
            );
          }}
        >
          <Field label={t('playbook')}>
            {(props) => (
              <NativeSelect
                {...props}
                required
                value={playbookId}
                onChange={(event) => setPlaybookId(event.target.value)}
              >
                <option value="" disabled>
                  {t('chooseResource')}
                </option>
                {playbooks.map((playbook) => (
                  <option key={playbook.id} value={playbook.id}>
                    {t('playbookOption', { name: playbook.name, count: playbook.itemCount })}
                  </option>
                ))}
              </NativeSelect>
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
            <Button type="submit" variant="primary" disabled={pending || !playbookId}>
              {t('import')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EvaluateItemDialog({ url, item }: { url: string; item: TrainingItemView }) {
  const t = useTranslations('training.plan');
  const tc = useTranslations('common');
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<TrainingItemStatus>(item.status);
  const [rating, setRating] = useState(item.rating ? String(item.rating) : '');
  const [note, setNote] = useState(item.ratingNote ?? '');
  const { pending, error, run } = useMutation();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setStatus(item.status);
          setRating(item.rating ? String(item.rating) : '');
          setNote(item.ratingNote ?? '');
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={t('evaluate', { title: item.title })}>
          {t('evaluateShort')}
        </Button>
      </DialogTrigger>
      <DialogContent title={item.title} description={t('evaluateHint')} closeLabel={tc('close')}>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            run(
              () =>
                apiFetch(`${url}/items/${item.id}`, {
                  method: 'PATCH',
                  json: {
                    status,
                    rating: rating ? Number(rating) : null,
                    ratingNote: textOrNull(note),
                  },
                }),
              { onDone: () => setOpen(false) },
            );
          }}
        >
          <Field label={t('status')}>
            {(props) => (
              <NativeSelect
                {...props}
                value={status}
                onChange={(event) => setStatus(event.target.value as TrainingItemStatus)}
              >
                {TRAINING_ITEM_STATUSES.map((value) => (
                  <option key={value} value={value}>
                    {t(`statuses.${value}`)}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
          <Field label={t('rating')} hint={t('ratingScale')}>
            {(props) => (
              <NativeSelect
                {...props}
                value={rating}
                onChange={(event) => setRating(event.target.value)}
              >
                <option value="">{t('noRating')}</option>
                {([1, 2, 3, 4, 5] as const).map((value) => (
                  <option key={value} value={value}>
                    {t(`scale.${value}`)}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
          <Field label={t('ratingNote')}>
            {(props) => (
              <Textarea
                {...props}
                maxLength={500}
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
            <Button type="submit" variant="primary" disabled={pending}>
              {tc('save')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
