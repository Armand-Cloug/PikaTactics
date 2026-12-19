'use client';

import { MATCH_FORMATS, type MatchFormat } from '@pika-tactics/validation';
import { Button, Callout, Field, Input, NativeSelect, Textarea } from '@pika-tactics/ui';
import { useTimeZone, useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { usePathname, useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type { MatchDetail, RosterView } from '@/lib/api-types';
import { fromWallInput, textOrNull, toWallInput } from '../events/event-meta';

/**
 * Création ou modification d'une rencontre. Le pool du veto vient par défaut
 * du pool Active Duty défini par l'administration ; il se modifie dans l'onglet veto.
 */
export function MatchForm({
  teams,
  team,
  rosters,
  initial,
  defaultStart,
  activeDutyCount,
}: {
  teams: { slug: string; name: string }[];
  team: string;
  rosters: RosterView[];
  initial?: MatchDetail;
  defaultStart: string;
  activeDutyCount: number;
}) {
  const t = useTranslations('matches.form');
  const tc = useTranslations('common');
  const timeZone = useTimeZone() ?? 'Europe/Paris';
  const toMessage = useErrorMessage();
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    opponentName: initial?.opponentName ?? '',
    opponentTag: initial?.opponentTag ?? '',
    competition: initial?.competition ?? '',
    scheduledAt: initial ? toWallInput(initial.scheduledAt, timeZone) : defaultStart,
    format: (initial?.format ?? 'BO1') as MatchFormat,
    notes: initial?.notes ?? '',
    rosterId: '',
  });
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((current) => ({ ...current, [key]: value }));
  const formatLocked = Boolean(initial?.veto.result);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const scheduledAt = fromWallInput(form.scheduledAt, timeZone);
    if (!scheduledAt) {
      setError(t('invalidDate'));
      return;
    }
    const payload = {
      opponentName: form.opponentName.trim(),
      opponentTag: textOrNull(form.opponentTag),
      competition: textOrNull(form.competition),
      scheduledAt,
      format: form.format,
      notes: textOrNull(form.notes),
    };
    startTransition(async () => {
      try {
        if (initial) {
          await apiFetch(`/api/v1/matches/${initial.id}`, { method: 'PATCH', json: payload });
          router.push(`/matches/${initial.id}`);
        } else {
          const created = await apiFetch<{ id: string }>(
            `/api/v1/teams/${encodeURIComponent(team)}/matches`,
            { method: 'POST', json: { ...payload, rosterId: form.rosterId || null } },
          );
          router.push(`/matches/${created.id}`);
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
        <Field label={t('team')}>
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
      <div className="grid gap-5 sm:grid-cols-[1fr_10rem]">
        <Field label={t('opponentName')}>
          {(props) => (
            <Input
              {...props}
              required
              maxLength={64}
              value={form.opponentName}
              onChange={(event) => set('opponentName', event.target.value)}
            />
          )}
        </Field>
        <Field label={t('opponentTag')}>
          {(props) => (
            <Input
              {...props}
              maxLength={8}
              pattern="[A-Za-z0-9.!?_\-]+"
              value={form.opponentTag}
              onChange={(event) => set('opponentTag', event.target.value)}
            />
          )}
        </Field>
      </div>
      <Field label={t('competition')} hint={t('competitionHint')}>
        {(props) => (
          <Input
            {...props}
            maxLength={80}
            value={form.competition}
            onChange={(event) => set('competition', event.target.value)}
          />
        )}
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label={t('scheduledAt')} hint={t('timeZoneHint', { timeZone })}>
          {(props) => (
            <Input
              {...props}
              type="datetime-local"
              required
              value={form.scheduledAt}
              onChange={(event) => set('scheduledAt', event.target.value)}
            />
          )}
        </Field>
        <Field
          label={t('format')}
          hint={formatLocked ? t('formatLocked') : initial ? t('formatChangeHint') : undefined}
        >
          {(props) => (
            <NativeSelect
              {...props}
              disabled={formatLocked}
              value={form.format}
              onChange={(event) => set('format', event.target.value as MatchFormat)}
            >
              {MATCH_FORMATS.map((format) => (
                <option key={format} value={format}>
                  {t(`formats.${format}`)}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
      </div>
      {initial ? null : (
        <>
          <Field label={t('roster')} hint={t('rosterHint')}>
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
          <Callout tone={activeDutyCount > 0 ? 'info' : 'warning'}>
            {activeDutyCount > 0 ? t('poolDefault', { count: activeDutyCount }) : t('poolEmpty')}
          </Callout>
        </>
      )}
      <Field label={t('notes')} hint={t('notesHint')}>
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
