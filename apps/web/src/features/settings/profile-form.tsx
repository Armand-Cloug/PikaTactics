'use client';

import { updateProfileSchema } from '@pika-tactics/validation';
import { Button, Callout, Field, Input, Textarea } from '@pika-tactics/ui';
import { useTranslations } from 'next-intl';
import { useState, useTransition, type FormEvent } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';

export function ProfileForm({
  displayName,
  bio,
  personaName,
}: {
  displayName: string | null;
  bio: string | null;
  personaName: string | null;
}) {
  const t = useTranslations();
  const toMessage = useErrorMessage();
  const router = useRouter();
  const [values, setValues] = useState({ displayName: displayName ?? '', bio: bio ?? '' });
  const [status, setStatus] = useState<{ tone: 'success' | 'danger'; message: string } | null>(
    null,
  );
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = updateProfileSchema.safeParse({
      displayName: values.displayName.trim() ? values.displayName : null,
      bio: values.bio.trim() ? values.bio : null,
    });
    if (!parsed.success) {
      setStatus({ tone: 'danger', message: t('errors.VALIDATION_FAILED') });
      return;
    }
    startTransition(async () => {
      try {
        await apiFetch('/api/v1/users/me', { method: 'PATCH', json: parsed.data });
        setStatus({ tone: 'success', message: t('common.saved') });
        router.refresh();
      } catch (error) {
        setStatus({ tone: 'danger', message: toMessage(error) });
      }
    });
  }

  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      <Field label={t('settings.displayName')} hint={t('settings.displayNameHint')}>
        {(props) => (
          <Input
            {...props}
            value={values.displayName}
            maxLength={32}
            placeholder={personaName ?? undefined}
            onChange={(event) => setValues({ ...values, displayName: event.target.value })}
          />
        )}
      </Field>
      <Field label={t('settings.bio')} hint={t('settings.bioHint')}>
        {(props) => (
          <Textarea
            {...props}
            value={values.bio}
            maxLength={280}
            onChange={(event) => setValues({ ...values, bio: event.target.value })}
          />
        )}
      </Field>
      {personaName ? (
        <p className="text-xs text-fg-2">
          {t('settings.steamName')} : <span className="text-fg">{personaName}</span>
        </p>
      ) : null}
      {status ? (
        <Callout tone={status.tone} role={status.tone === 'danger' ? 'alert' : 'status'}>
          {status.message}
        </Callout>
      ) : null}
      <div>
        <Button type="submit" variant="primary" loading={pending}>
          {t('common.save')}
        </Button>
      </div>
    </form>
  );
}
