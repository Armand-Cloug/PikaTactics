'use client';

import { EXERCISE_CATEGORIES, type ExerciseCategory } from '@pika-tactics/validation';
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
  Textarea,
} from '@pika-tactics/ui';
import { Dumbbell, Pencil, Plus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { apiFetch } from '@/lib/api-client';
import type { TrainingExerciseView } from '@/lib/api-types';
import { PublishButton } from '../community/publish-dialog';
import { textOrNull } from '../events/event-meta';
import { useMutation } from '../events/use-mutation';

/** Exercices réutilisables de l'équipe (ajoutés aux plans de séance). */
export function ExercisesLibrary({
  team,
  exercises,
  canManage,
  canShare = false,
  maps,
}: {
  team: string;
  exercises: TrainingExerciseView[];
  canManage: boolean;
  /** Publication dans le Community Hub (vérifiée par l'API). */
  canShare?: boolean;
  maps: { slug: string; name: string }[];
}) {
  const t = useTranslations('training.exercises');
  const url = `/api/v1/teams/${encodeURIComponent(team)}/exercises`;
  const { pending, error, run } = useMutation();
  const mapName = new Map(maps.map((map) => [map.slug, map.name]));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-mono text-xs text-fg-2">{t('count', { count: exercises.length })}</p>
        {canManage ? <ExerciseDialog url={url} maps={maps} /> : null}
      </div>
      {exercises.length === 0 ? (
        <EmptyState
          icon={<Dumbbell />}
          title={t('emptyTitle')}
          description={canManage ? t('emptyManage') : t('emptyText')}
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-busy={pending}>
          {exercises.map((exercise) => (
            <li
              key={exercise.id}
              className="flex flex-col gap-2 rounded-md border border-line bg-bg-2 p-4"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone="accent">{t(`categories.${exercise.category}`)}</Badge>
                {exercise.durationMinutes ? (
                  <Badge>{t('minutes', { minutes: exercise.durationMinutes })}</Badge>
                ) : null}
                {exercise.mapSlug ? (
                  <Badge>{mapName.get(exercise.mapSlug) ?? exercise.mapSlug}</Badge>
                ) : null}
              </div>
              <h3 className="font-display text-lg font-bold uppercase leading-tight tracking-wide text-fg">
                {exercise.title}
              </h3>
              {exercise.description ? (
                <p className="whitespace-pre-line text-sm text-fg-2">{exercise.description}</p>
              ) : null}
              <p className="mt-auto font-mono text-xs text-fg-3">
                {t('usage', { count: exercise.usage })}
              </p>
              {canManage || canShare ? (
                <div className="flex flex-wrap gap-2 border-t border-line pt-2">
                  {canShare ? (
                    <PublishButton
                      kind="EXERCISE"
                      sourceId={exercise.id}
                      defaultTitle={exercise.title}
                      variant="ghost"
                    />
                  ) : null}
                </div>
              ) : null}
              {canManage ? (
                <div className="flex gap-2 border-t border-line pt-2">
                  <ExerciseDialog url={url} maps={maps} exercise={exercise} />
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={t('delete', { title: exercise.title })}
                    disabled={pending}
                    onClick={() =>
                      run(() => apiFetch(`${url}/${exercise.id}`, { method: 'DELETE' }))
                    }
                  >
                    <Trash2 aria-hidden />
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {error ? (
        <Callout tone="danger" role="alert">
          {error}
        </Callout>
      ) : null}
    </div>
  );
}

function ExerciseDialog({
  url,
  maps,
  exercise,
}: {
  url: string;
  maps: { slug: string; name: string }[];
  exercise?: TrainingExerciseView;
}) {
  const t = useTranslations('training.exercises');
  const tc = useTranslations('common');
  const [open, setOpen] = useState(false);
  const initial = () => ({
    title: exercise?.title ?? '',
    description: exercise?.description ?? '',
    category: (exercise?.category ?? 'OTHER') as ExerciseCategory,
    duration: exercise?.durationMinutes ? String(exercise.durationMinutes) : '',
    mapSlug: exercise?.mapSlug ?? '',
  });
  const [form, setForm] = useState(initial);
  const set = <K extends keyof ReturnType<typeof initial>>(
    key: K,
    value: ReturnType<typeof initial>[K],
  ) => setForm((current) => ({ ...current, [key]: value }));
  const { pending, error, run } = useMutation();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setForm(initial());
      }}
    >
      <DialogTrigger asChild>
        {exercise ? (
          <Button size="sm" variant="secondary">
            <Pencil aria-hidden />
            {t('edit')}
          </Button>
        ) : (
          <Button variant="primary">
            <Plus aria-hidden />
            {t('create')}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent
        title={exercise ? t('edit') : t('create')}
        description={t('hint')}
        closeLabel={tc('close')}
      >
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const payload = {
              title: form.title.trim(),
              description: textOrNull(form.description),
              category: form.category,
              durationMinutes: form.duration ? Number(form.duration) : null,
              mapSlug: form.mapSlug || null,
            };
            run(
              () =>
                exercise
                  ? apiFetch(`${url}/${exercise.id}`, { method: 'PATCH', json: payload })
                  : apiFetch(url, { method: 'POST', json: payload }),
              { onDone: () => setOpen(false) },
            );
          }}
        >
          <Field label={t('title')}>
            {(props) => (
              <Input
                {...props}
                required
                minLength={2}
                maxLength={80}
                value={form.title}
                onChange={(event) => set('title', event.target.value)}
              />
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={t('category')}>
              {(props) => (
                <NativeSelect
                  {...props}
                  value={form.category}
                  onChange={(event) => set('category', event.target.value as ExerciseCategory)}
                >
                  {EXERCISE_CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {t(`categories.${category}`)}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
            <Field label={t('duration')}>
              {(props) => (
                <Input
                  {...props}
                  type="number"
                  min={1}
                  max={240}
                  value={form.duration}
                  onChange={(event) => set('duration', event.target.value)}
                />
              )}
            </Field>
            <Field label={t('map')}>
              {(props) => (
                <NativeSelect
                  {...props}
                  value={form.mapSlug}
                  onChange={(event) => set('mapSlug', event.target.value)}
                >
                  <option value="">{t('anyMap')}</option>
                  {maps.map((map) => (
                    <option key={map.slug} value={map.slug}>
                      {map.name}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
          </div>
          <Field label={t('description')}>
            {(props) => (
              <Textarea
                {...props}
                maxLength={2000}
                value={form.description}
                onChange={(event) => set('description', event.target.value)}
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
