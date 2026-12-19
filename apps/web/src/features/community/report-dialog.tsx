'use client';

import {
  Button,
  Callout,
  Dialog,
  DialogContent,
  Field,
  NativeSelect,
  Textarea,
} from '@pika-tactics/ui';
import { Flag } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, useTransition, type FormEvent } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { ApiClientError, apiFetch } from '@/lib/api-client';
import type { ReportReason, ReportTargetType } from '@/lib/api-types';

const REASONS: readonly ReportReason[] = [
  'SPAM',
  'ABUSE',
  'ILLEGAL',
  'PRIVATE_DATA',
  'CHEATING',
  'COPYRIGHT',
  'OTHER',
];

/** Signaler une publication, un commentaire ou un compte (examen par la modération). */
export function ReportButton({
  target,
  token,
  variant = 'ghost',
  label,
}: {
  target: { type: ReportTargetType; id: string };
  token?: string;
  variant?: 'ghost' | 'outline';
  label?: string;
}) {
  const t = useTranslations('community.report');
  const tc = useTranslations('common');
  const toMessage = useErrorMessage();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason>('SPAM');
  const [details, setDetails] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      try {
        await apiFetch('/api/v1/community/reports', {
          method: 'POST',
          json: { target, reason, details: details.trim() || null, ...(token ? { k: token } : {}) },
        });
        setDone(true);
      } catch (caught) {
        if (caught instanceof ApiClientError && caught.status === 409) setError(t('already'));
        else setError(toMessage(caught));
      }
    });
  }

  return (
    <>
      <Button size="sm" variant={variant} onClick={() => setOpen(true)}>
        <Flag aria-hidden />
        {label ?? t('button')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title={t(`title.${target.type}`)}
          description={t('description')}
          closeLabel={tc('close')}
        >
          {done ? (
            <div className="grid gap-4">
              <Callout tone="success">{t('done')}</Callout>
              <div className="flex justify-end">
                <Button variant="primary" onClick={() => setOpen(false)}>
                  {tc('close')}
                </Button>
              </div>
            </div>
          ) : (
            <form onSubmit={submit} className="grid gap-4" noValidate>
              <Field label={t('reason')}>
                {(props) => (
                  <NativeSelect
                    {...props}
                    value={reason}
                    onChange={(event) => setReason(event.target.value as ReportReason)}
                  >
                    {REASONS.map((value) => (
                      <option key={value} value={value}>
                        {t(`reasons.${value}`)}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </Field>
              <Field label={t('details')} hint={t('detailsHint')}>
                {(props) => (
                  <Textarea
                    {...props}
                    rows={3}
                    maxLength={1000}
                    value={details}
                    onChange={(event) => setDetails(event.target.value)}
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
                <Button type="submit" variant="primary" loading={pending}>
                  {t('submit')}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
