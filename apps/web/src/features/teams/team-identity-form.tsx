'use client';

import { updateTeamSchema } from '@pika-tactics/validation';
import { Button, Callout, Field, Input, Textarea } from '@pika-tactics/ui';
import { useTranslations } from 'next-intl';
import { useState, useTransition, type FormEvent } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';

export function TeamIdentityForm({
  slug,
  name,
  tag,
  description,
}: {
  slug: string;
  name: string;
  tag: string | null;
  description: string | null;
}) {
  const t = useTranslations();
  const toMessage = useErrorMessage();
  const router = useRouter();
  const [values, setValues] = useState({ name, tag: tag ?? '', description: description ?? '' });
  const [status, setStatus] = useState<{ tone: 'success' | 'danger'; message: string } | null>(
    null,
  );
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = updateTeamSchema.safeParse({
      name: values.name,
      tag: values.tag ? values.tag : null,
      description: values.description ? values.description : null,
    });
    if (!parsed.success) {
      setStatus({ tone: 'danger', message: t('errors.VALIDATION_FAILED') });
      return;
    }
    startTransition(async () => {
      try {
        await apiFetch(`/api/v1/teams/${slug}`, { method: 'PATCH', json: parsed.data });
        setStatus({ tone: 'success', message: t('common.saved') });
        router.refresh();
      } catch (error) {
        setStatus({ tone: 'danger', message: toMessage(error) });
      }
    });
  }

  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
        <Field label={t('teams.name')}>
          {(props) => (
            <Input
              {...props}
              value={values.name}
              maxLength={48}
              onChange={(event) => setValues({ ...values, name: event.target.value })}
            />
          )}
        </Field>
        <Field label={t('teams.tag')}>
          {(props) => (
            <Input
              {...props}
              value={values.tag}
              maxLength={6}
              onChange={(event) => setValues({ ...values, tag: event.target.value })}
            />
          )}
        </Field>
      </div>
      <Field label={t('teams.description')}>
        {(props) => (
          <Textarea
            {...props}
            value={values.description}
            maxLength={500}
            onChange={(event) => setValues({ ...values, description: event.target.value })}
          />
        )}
      </Field>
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
