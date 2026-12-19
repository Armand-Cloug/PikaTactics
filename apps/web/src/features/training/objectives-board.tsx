'use client';

import {
  LEETIFY_OBJECTIVE_METRICS,
  OBJECTIVE_MEASURES,
  type LeetifyObjectiveMetric,
  type ObjectiveMeasure,
  type ObjectiveStatus,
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
  Textarea,
} from '@pika-tactics/ui';
import { Flag, Plus, Trash2 } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { apiFetch } from '@/lib/api-client';
import type { ObjectiveDetail, ObjectiveView, TeamMemberView } from '@/lib/api-types';
import { textOrNull } from '../events/event-meta';
import { useMutation } from '../events/use-mutation';

const STATUS_TONE: Record<ObjectiveStatus, 'accent' | 'success' | 'neutral'> = {
  ACTIVE: 'accent',
  ACHIEVED: 'success',
  ABANDONED: 'neutral',
};

/** Valeur Leetify actuelle (cache temporaire) d'une métrique citée par un objectif. */
export type LeetifyValues = Partial<Record<LeetifyObjectiveMetric, number | null>>;

export function ObjectivesBoard({
  team,
  objectives,
  members,
  canManage,
  myMemberId,
  leetify,
}: {
  team: string;
  objectives: ObjectiveView[];
  members: TeamMemberView[];
  canManage: boolean;
  myMemberId: string | null;
  leetify: LeetifyValues | null;
}) {
  const t = useTranslations('training.objectives');
  const collective = objectives.filter((objective) => objective.scope === 'TEAM');
  const individual = objectives.filter((objective) => objective.scope === 'INDIVIDUAL');
  const sections = [
    { key: 'collective', items: collective, empty: t('collectiveEmpty') },
    { key: 'individual', items: individual, empty: t('individualEmpty') },
  ] as const;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-3xl text-sm text-fg-2">{t('method')}</p>
        {myMemberId || canManage ? (
          <CreateObjectiveDialog
            team={team}
            members={members}
            canManage={canManage}
            myMemberId={myMemberId}
          />
        ) : null}
      </div>
      {sections.map((section) => (
        <Panel key={section.key} aria-label={t(section.key)}>
          <PanelHeader
            title={t(section.key)}
            actions={
              <span className="font-mono text-xs text-fg-2">
                {t('count', { count: section.items.length })}
              </span>
            }
          />
          <PanelBody>
            {section.items.length === 0 ? (
              <EmptyState icon={<Flag />} title={section.empty} />
            ) : (
              <ul className="grid gap-3 md:grid-cols-2">
                {section.items.map((objective) => (
                  <ObjectiveCard
                    key={objective.id}
                    team={team}
                    objective={objective}
                    leetify={
                      objective.leetifyMetric && objective.member?.id === myMemberId && leetify
                        ? (leetify[objective.leetifyMetric] ?? null)
                        : undefined
                    }
                  />
                ))}
              </ul>
            )}
          </PanelBody>
        </Panel>
      ))}
    </div>
  );
}

function ObjectiveCard({
  team,
  objective,
  leetify,
}: {
  team: string;
  objective: ObjectiveView;
  leetify: number | null | undefined;
}) {
  const t = useTranslations('training.objectives');
  const tm = useTranslations('analytics.metrics');
  const format = useFormatter();
  const url = `/api/v1/teams/${encodeURIComponent(team)}/objectives/${objective.id}`;
  const { pending, error, run } = useMutation();
  const value = (number: number | null) =>
    number === null
      ? '—'
      : `${format.number(number, { maximumFractionDigits: 2 })}${objective.unit ? ` ${objective.unit}` : ''}`;
  return (
    <li className="flex flex-col gap-2 rounded-md border border-line bg-bg/40 p-4">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone={STATUS_TONE[objective.status]}>{t(`statuses.${objective.status}`)}</Badge>
        {objective.member ? <Badge>{objective.member.user.name}</Badge> : null}
        {objective.dueDate ? (
          <Badge>{t('due', { date: new Date(`${objective.dueDate}T12:00:00Z`) })}</Badge>
        ) : null}
      </div>
      <h3 className="font-display text-lg font-bold uppercase leading-tight tracking-wide text-fg">
        {objective.title}
      </h3>
      {objective.description ? (
        <p className="whitespace-pre-line text-sm text-fg-2">{objective.description}</p>
      ) : null}
      {objective.measure === 'NUMERIC' ? (
        <div className="space-y-1.5">
          <p className="flex flex-wrap justify-between gap-2 font-mono text-xs text-fg-2">
            <span>{t('baseline', { value: value(objective.baseline) })}</span>
            <span>
              {t('current', { value: objective.current ? value(objective.current.value) : '—' })}
            </span>
            <span>{t('target', { value: value(objective.target) })}</span>
          </p>
          {objective.progress !== null ? (
            <div
              role="progressbar"
              aria-label={t('progressLabel')}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(objective.progress * 100)}
              className="h-2 overflow-hidden rounded-full bg-raised"
            >
              <div
                className="h-full rounded-full bg-accent"
                style={{ width: `${Math.round(objective.progress * 100)}%` }}
              />
            </div>
          ) : (
            <p className="text-xs text-fg-3">{t('noProgress')}</p>
          )}
          {objective.progress !== null ? (
            <p className="font-mono text-xs text-fg-3">
              {t('progressValue', { percent: Math.round(objective.progress * 100) })}
            </p>
          ) : null}
        </div>
      ) : null}
      {objective.leetifyMetric ? (
        <p className="rounded-sm border border-leetify/40 px-2 py-1 text-xs text-fg-2">
          {t('leetifyReference', { metric: tm(objective.leetifyMetric) })}
          {leetify !== undefined ? (
            <>
              {' · '}
              <span className="font-mono text-leetify">
                {t('leetifyCurrent', {
                  value:
                    leetify === null ? '—' : format.number(leetify, { maximumFractionDigits: 2 }),
                })}
              </span>
            </>
          ) : null}
        </p>
      ) : null}
      <p className="mt-auto font-mono text-xs text-fg-3">
        {t('checkpoints', { count: objective.checkpointCount })}
      </p>
      {objective.canEdit ? (
        <div className="flex flex-wrap gap-2 border-t border-line pt-2">
          <CheckpointsDialog url={url} objective={objective} />
          {objective.status === 'ACTIVE' ? (
            <>
              <Button
                size="sm"
                variant="secondary"
                disabled={pending}
                onClick={() =>
                  run(() => apiFetch(url, { method: 'PATCH', json: { status: 'ACHIEVED' } }))
                }
              >
                {t('markAchieved')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={pending}
                onClick={() =>
                  run(() => apiFetch(url, { method: 'PATCH', json: { status: 'ABANDONED' } }))
                }
              >
                {t('markAbandoned')}
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() =>
                run(() => apiFetch(url, { method: 'PATCH', json: { status: 'ACTIVE' } }))
              }
            >
              {t('reactivate')}
            </Button>
          )}
          <Button
            size="icon"
            variant="ghost"
            aria-label={t('delete', { title: objective.title })}
            disabled={pending}
            onClick={() => run(() => apiFetch(url, { method: 'DELETE' }))}
          >
            <Trash2 aria-hidden />
          </Button>
        </div>
      ) : null}
      {error ? (
        <Callout tone="danger" role="alert">
          {error}
        </Callout>
      ) : null}
    </li>
  );
}

function CheckpointsDialog({ url, objective }: { url: string; objective: ObjectiveView }) {
  const t = useTranslations('training.objectives');
  const tc = useTranslations('common');
  const format = useFormatter();
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<ObjectiveDetail | null>(null);
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');
  const [recordedOn, setRecordedOn] = useState(() => new Date().toISOString().slice(0, 10));
  const { pending, error, setError, run } = useMutation();

  function load() {
    apiFetch<ObjectiveDetail>(url)
      .then(setDetail)
      .catch(() => setError(t('loadFailed')));
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) load();
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="secondary">
          {t('track')}
        </Button>
      </DialogTrigger>
      <DialogContent title={objective.title} description={t('trackHint')} closeLabel={tc('close')}>
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            run(
              () =>
                apiFetch(`${url}/checkpoints`, {
                  method: 'POST',
                  json: {
                    value: objective.measure === 'NUMERIC' && value !== '' ? Number(value) : null,
                    note: textOrNull(note),
                    recordedOn,
                  },
                }),
              {
                onDone: () => {
                  setValue('');
                  setNote('');
                  load();
                },
              },
            );
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {objective.measure === 'NUMERIC' ? (
              <Field label={t('value', { unit: objective.unit ?? '' })}>
                {(props) => (
                  <Input
                    {...props}
                    type="number"
                    step="any"
                    required
                    value={value}
                    onChange={(event) => setValue(event.target.value)}
                  />
                )}
              </Field>
            ) : null}
            <Field label={t('recordedOn')}>
              {(props) => (
                <Input
                  {...props}
                  type="date"
                  required
                  value={recordedOn}
                  onChange={(event) => setRecordedOn(event.target.value)}
                />
              )}
            </Field>
          </div>
          <Field label={t('note')}>
            {(props) => (
              <Input
                {...props}
                maxLength={500}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            )}
          </Field>
          <Button type="submit" variant="primary" disabled={pending}>
            {t('addCheckpoint')}
          </Button>
        </form>
        {error ? (
          <Callout tone="danger" role="alert">
            {error}
          </Callout>
        ) : null}
        {detail ? (
          detail.checkpoints.length === 0 ? (
            <p className="text-sm text-fg-2">{t('noCheckpoints')}</p>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {detail.checkpoints.map((checkpoint) => (
                <li key={checkpoint.id} className="flex items-start justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <p className="font-mono text-xs text-fg-2">
                      {format.dateTime(new Date(`${checkpoint.recordedOn}T12:00:00Z`), {
                        dateStyle: 'medium',
                        timeZone: 'UTC',
                      })}
                      {checkpoint.recordedBy ? ` · ${checkpoint.recordedBy.name}` : ''}
                    </p>
                    {checkpoint.value !== null ? (
                      <p className="font-mono text-fg">
                        {format.number(checkpoint.value, { maximumFractionDigits: 2 })}
                        {objective.unit ? ` ${objective.unit}` : ''}
                      </p>
                    ) : null}
                    {checkpoint.note ? <p className="text-fg-2">{checkpoint.note}</p> : null}
                  </div>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={t('deleteCheckpoint')}
                    disabled={pending}
                    onClick={() =>
                      run(
                        () => apiFetch(`${url}/checkpoints/${checkpoint.id}`, { method: 'DELETE' }),
                        {
                          onDone: load,
                        },
                      )
                    }
                  >
                    <Trash2 aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
          )
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function CreateObjectiveDialog({
  team,
  members,
  canManage,
  myMemberId,
}: {
  team: string;
  members: TeamMemberView[];
  canManage: boolean;
  myMemberId: string | null;
}) {
  const t = useTranslations('training.objectives');
  const tm = useTranslations('analytics.metrics');
  const tc = useTranslations('common');
  const [open, setOpen] = useState(false);
  const initialMember = canManage ? '' : (myMemberId ?? '');
  const [form, setForm] = useState({
    memberId: initialMember,
    title: '',
    description: '',
    measure: 'CHECK' as ObjectiveMeasure,
    unit: '',
    baseline: '',
    target: '',
    dueDate: '',
    leetifyMetric: '' as LeetifyObjectiveMetric | '',
  });
  const set = <K extends keyof typeof form>(key: K, next: (typeof form)[K]) =>
    setForm((current) => ({ ...current, [key]: next }));
  const { pending, error, run } = useMutation();
  const assignable = canManage ? members : members.filter((member) => member.id === myMemberId);
  const numeric = form.measure === 'NUMERIC';

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="primary">
          <Plus aria-hidden />
          {t('create')}
        </Button>
      </DialogTrigger>
      <DialogContent title={t('create')} description={t('createHint')} closeLabel={tc('close')}>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            run(
              () =>
                apiFetch(`/api/v1/teams/${encodeURIComponent(team)}/objectives`, {
                  method: 'POST',
                  json: {
                    memberId: form.memberId || null,
                    title: form.title.trim(),
                    description: textOrNull(form.description),
                    measure: form.measure,
                    unit: numeric ? textOrNull(form.unit) : null,
                    baseline: numeric && form.baseline !== '' ? Number(form.baseline) : null,
                    target: numeric && form.target !== '' ? Number(form.target) : null,
                    dueDate: form.dueDate || null,
                    leetifyMetric:
                      numeric && form.memberId && form.leetifyMetric ? form.leetifyMetric : null,
                  },
                }),
              { onDone: () => setOpen(false) },
            );
          }}
        >
          <Field label={t('scope')}>
            {(props) => (
              <NativeSelect
                {...props}
                value={form.memberId}
                onChange={(event) => set('memberId', event.target.value)}
              >
                {canManage ? <option value="">{t('collectiveOption')}</option> : null}
                {assignable.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.id === myMemberId
                      ? t('mineOption')
                      : t('memberOption', { name: member.user.name })}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
          <Field label={t('titleLabel')}>
            {(props) => (
              <Input
                {...props}
                required
                minLength={2}
                maxLength={120}
                value={form.title}
                onChange={(event) => set('title', event.target.value)}
              />
            )}
          </Field>
          <Field label={t('description')}>
            {(props) => (
              <Textarea
                {...props}
                maxLength={1000}
                value={form.description}
                onChange={(event) => set('description', event.target.value)}
              />
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('measure')}>
              {(props) => (
                <NativeSelect
                  {...props}
                  value={form.measure}
                  onChange={(event) => set('measure', event.target.value as ObjectiveMeasure)}
                >
                  {OBJECTIVE_MEASURES.map((measure) => (
                    <option key={measure} value={measure}>
                      {t(`measures.${measure}`)}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
            <Field label={t('dueDate')}>
              {(props) => (
                <Input
                  {...props}
                  type="date"
                  value={form.dueDate}
                  onChange={(event) => set('dueDate', event.target.value)}
                />
              )}
            </Field>
          </div>
          {numeric ? (
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label={t('baselineLabel')}>
                {(props) => (
                  <Input
                    {...props}
                    type="number"
                    step="any"
                    value={form.baseline}
                    onChange={(event) => set('baseline', event.target.value)}
                  />
                )}
              </Field>
              <Field label={t('targetLabel')}>
                {(props) => (
                  <Input
                    {...props}
                    type="number"
                    step="any"
                    required
                    value={form.target}
                    onChange={(event) => set('target', event.target.value)}
                  />
                )}
              </Field>
              <Field label={t('unit')}>
                {(props) => (
                  <Input
                    {...props}
                    maxLength={24}
                    value={form.unit}
                    onChange={(event) => set('unit', event.target.value)}
                  />
                )}
              </Field>
            </div>
          ) : null}
          {numeric && form.memberId ? (
            <Field label={t('leetifyMetric')} hint={t('leetifyMetricHint')}>
              {(props) => (
                <NativeSelect
                  {...props}
                  value={form.leetifyMetric}
                  onChange={(event) =>
                    set('leetifyMetric', event.target.value as LeetifyObjectiveMetric | '')
                  }
                >
                  <option value="">{t('noMetric')}</option>
                  {LEETIFY_OBJECTIVE_METRICS.map((metric) => (
                    <option key={metric} value={metric}>
                      {tm(metric)}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
          ) : null}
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
              {t('create')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
