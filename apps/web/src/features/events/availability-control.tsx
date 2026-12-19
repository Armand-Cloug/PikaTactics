'use client';

import type { Availability } from '@pika-tactics/validation';
import { Button, Callout, Input, cn } from '@pika-tactics/ui';
import { Check, CircleHelp, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { apiFetch } from '@/lib/api-client';
import { textOrNull } from './event-meta';
import { useMutation } from './use-mutation';

const CHOICES = [
  { value: 'AVAILABLE', icon: Check, active: 'border-success bg-success/15 text-green-200' },
  { value: 'MAYBE', icon: CircleHelp, active: 'border-accent bg-accent/15 text-accent' },
  { value: 'UNAVAILABLE', icon: X, active: 'border-danger bg-danger/15 text-red-200' },
] as const;

/** Réponse du participant convoqué : disponible, incertain ou indisponible, avec une note. */
export function AvailabilityControl({
  url,
  current,
  note,
}: {
  url: string;
  current: Availability;
  note: string | null;
}) {
  const t = useTranslations('events');
  const noteId = useId();
  const [draft, setDraft] = useState(note ?? '');
  const { pending, error, run } = useMutation();

  function answer(availability: Availability) {
    run(() =>
      apiFetch(`${url}/availability`, {
        method: 'PUT',
        json: { availability, note: textOrNull(draft) },
      }),
    );
  }

  return (
    <div className="space-y-3" aria-busy={pending}>
      <div role="group" aria-label={t('myAvailability')} className="grid grid-cols-3 gap-2">
        {CHOICES.map(({ value, icon: Icon, active }) => (
          <button
            key={value}
            type="button"
            aria-pressed={current === value}
            disabled={pending}
            onClick={() => answer(value)}
            className={cn(
              'flex min-h-14 flex-col items-center justify-center gap-1 rounded-md border px-1 py-2 text-xs font-medium transition-colors',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60',
              current === value ? active : 'border-line-strong text-fg-2 hover:bg-raised',
            )}
          >
            <Icon className="size-4 shrink-0" aria-hidden />
            <span className="text-center leading-tight break-words">
              {t(`availability.${value}`)}
            </span>
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <label htmlFor={noteId} className="sr-only">
          {t('availabilityNote')}
        </label>
        <Input
          id={noteId}
          value={draft}
          maxLength={200}
          placeholder={t('availabilityNotePlaceholder')}
          onChange={(event) => setDraft(event.target.value)}
        />
        <Button
          variant="secondary"
          disabled={pending || current === 'UNKNOWN' || draft === (note ?? '')}
          onClick={() => answer(current)}
        >
          {t('saveNote')}
        </Button>
      </div>
      {error ? (
        <Callout tone="danger" role="alert">
          {error}
        </Callout>
      ) : null}
    </div>
  );
}
