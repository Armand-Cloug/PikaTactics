'use client';

import { TRAINING_KINDS, type TrainingKind } from '@pika-tactics/validation';
import { Button, Callout, Field, Input, NativeSelect, Textarea } from '@pika-tactics/ui';
import { useTimeZone, useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { usePathname, useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type { MatchSummary, RosterView, TrainingSessionDetail } from '@/lib/api-types';
import { fromWallInput, textOrNull, toWallInput } from '../events/event-meta';

const DURATIONS = [30, 45, 60, 90, 120, 150, 180, 240];

export interface SessionFormTeam {
  slug: string;
  name: string;
}

/**
 * Création ou modification d'une séance. Heure saisie dans le fuseau
 * d'affichage, envoyée en instant ISO. Changer d'équipe recharge la page
 * (rosters et matchs de l'équipe choisie).
 */
export function SessionForm({
  teams,
  team,
  rosters,
  matches,
  initial,
  defaultStart,
  defaultMatchId = '',
}: {
  teams: SessionFormTeam[];
  team: string;
  rosters: RosterView[];
  matches: MatchSummary[];
  initial?: TrainingSessionDetail;
  defaultStart: string;
  defaultMatchId?: string;
}) {
  const t = useTranslations('training.form');
  const tk = useTranslations('training.kinds');
  const tc = useTranslations('common');
  const timeZone = useTimeZone() ?? 'Europe/Paris';
  const toMessage = useErrorMessage();
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    kind: (initial?.kind ?? 'PRACTICE') as TrainingKind,
    title: initial?.title ?? '',
    startsAt: initial ? toWallInput(initial.startsAt, timeZone) : defaultStart,
    durationMinutes: initial?.durationMinutes ?? 120,
    opponent: initial?.opponent ?? '',
    location: initial?.location ?? '',
    goals: initial?.goals ?? '',
    notes: initial?.notes ?? '',
    matchId: initial?.match?.id ?? defaultMatchId,
    rosterId: '',
  });
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((current) => ({ ...current, [key]: value }));
  const durations = DURATIONS.includes(form.durationMinutes)
    ? DURATIONS
    : [...DURATIONS, form.durationMinutes].sort((a, b) => a - b);
  const linkable =
    initial?.match && !matches.some((match) => match.id === initial.match?.id)
      ? [
          {
            id: initial.match.id,
            opponentName: initial.match.opponentName,
            scheduledAt: initial.match.scheduledAt,
          },
          ...matches,
        ]
      : matches;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const startsAt = fromWallInput(form.startsAt, timeZone);
    if (!startsAt) {
      setError(t('invalidDate'));
      return;
    }
    const payload = {
      kind: form.kind,
      title: form.title.trim(),
      startsAt,
      durationMinutes: form.durationMinutes,
      opponent: form.kind === 'SCRIM' ? textOrNull(form.opponent) : null,
      location: textOrNull(form.location),
      goals: textOrNull(form.goals),
      notes: textOrNull(form.notes),
      matchId: form.matchId || null,
    };
    startTransition(async () => {
      try {
        if (initial) {
          await apiFetch(`/api/v1/training-sessions/${initial.id}`, {
            method: 'PATCH',
            json: payload,
          });
          router.push(`/training/sessions/${initial.id}`);
        } else {
          const created = await apiFetch<{ id: string }>(
            `/api/v1/teams/${encodeURIComponent(team)}/training-sessions`,
            { method: 'POST', json: { ...payload, rosterId: form.rosterId || null } },
          );
          router.push(`/training/sessions/${created.id}`);
        }
        router.refresh();
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  return (
    <form onSubmit={submit} className="grid gap-5" aria-busy={pending}>
      {initial ? null : (
        <Field label={t('team')} hint={teams.length > 1 ? t('teamHint') : undefined}>
          {(props) => (
            <NativeSelect
              {...props}
              value={team}
              onChange={(event) => router.replace(`${pathname}?team=${event.target.value}`)}
            >
              {teams.map((entry) => (
                <option key={entry.slug} value={entry.slug}>
                  {entry.name}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
      )}
      <div className="grid gap-5 sm:grid-cols-[12rem_1fr]">
        <Field label={t('kind')}>
          {(props) => (
            <NativeSelect
              {...props}
              value={form.kind}
              onChange={(event) => set('kind', event.target.value as TrainingKind)}
            >
              {TRAINING_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {tk(kind)}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Field label={t('title')}>
          {(props) => (
            <Input
              {...props}
              required
              minLength={2}
              maxLength={80}
              value={form.title}
              placeholder={t('titlePlaceholder')}
              onChange={(event) => set('title', event.target.value)}
            />
          )}
        </Field>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label={t('startsAt')} hint={t('timeZoneHint', { timeZone })}>
          {(props) => (
            <Input
              {...props}
              type="datetime-local"
              required
              value={form.startsAt}
              onChange={(event) => set('startsAt', event.target.value)}
            />
          )}
        </Field>
        <Field label={t('duration')}>
          {(props) => (
            <NativeSelect
              {...props}
              value={form.durationMinutes}
              onChange={(event) => set('durationMinutes', Number(event.target.value))}
            >
              {durations.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {t('minutes', { minutes })}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        {form.kind === 'SCRIM' ? (
          <Field label={t('opponent')}>
            {(props) => (
              <Input
                {...props}
                maxLength={64}
                value={form.opponent}
                onChange={(event) => set('opponent', event.target.value)}
              />
            )}
          </Field>
        ) : null}
        <Field label={t('location')} hint={t('locationHint')}>
          {(props) => (
            <Input
              {...props}
              maxLength={120}
              value={form.location}
              onChange={(event) => set('location', event.target.value)}
            />
          )}
        </Field>
      </div>
      <Field label={t('match')} hint={t('matchHint')}>
        {(props) => (
          <NativeSelect
            {...props}
            value={form.matchId}
            onChange={(event) => set('matchId', event.target.value)}
          >
            <option value="">{t('noMatch')}</option>
            {linkable.map((match) => (
              <option key={match.id} value={match.id}>
                {t('matchOption', {
                  opponent: match.opponentName,
                  date: new Date(match.scheduledAt),
                })}
              </option>
            ))}
          </NativeSelect>
        )}
      </Field>
      {initial ? null : (
        <Field label={t('participants')} hint={t('participantsHint')}>
          {(props) => (
            <NativeSelect
              {...props}
              value={form.rosterId}
              onChange={(event) => set('rosterId', event.target.value)}
            >
              <option value="">{t('wholeTeam')}</option>
              {rosters.map((roster) => (
                <option key={roster.id} value={roster.id}>
                  {t('rosterOption', { name: roster.name, count: roster.members.length })}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
      )}
      <Field label={t('goals')} hint={t('goalsHint')}>
        {(props) => (
          <Textarea
            {...props}
            maxLength={2000}
            value={form.goals}
            onChange={(event) => set('goals', event.target.value)}
          />
        )}
      </Field>
      <Field label={t('notes')}>
        {(props) => (
          <Textarea
            {...props}
            maxLength={5000}
            value={form.notes}
            onChange={(event) => set('notes', event.target.value)}
          />
        )}
      </Field>
      {error ? (
        <Callout tone="danger" role="alert">
          {error}
        </Callout>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => router.back()}>
          {tc('cancel')}
        </Button>
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? tc('saving') : initial ? tc('save') : t('create')}
        </Button>
      </div>
    </form>
  );
}
