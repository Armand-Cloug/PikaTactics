'use client';

import { DELETE_ACCOUNT_CONFIRMATION } from '@pika-tactics/validation';
import {
  Button,
  Callout,
  Dialog,
  DialogContent,
  DialogTrigger,
  Field,
  Input,
} from '@pika-tactics/ui';
import { Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, useTransition, type FormEvent } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { useRouter } from '@/i18n/navigation';
import { ApiClientError, apiFetch } from '@/lib/api-client';

export function DeleteAccount() {
  const t = useTranslations();
  const toMessage = useErrorMessage();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      try {
        await apiFetch('/api/v1/users/me', { method: 'DELETE', json: { confirmation } });
        router.replace('/');
        router.refresh();
      } catch (caught) {
        const teams =
          caught instanceof ApiClientError
            ? (caught.payload?.details as { teams?: string[] } | undefined)?.teams
            : undefined;
        setError(
          teams?.length
            ? t('settings.deleteBlocked', { teams: teams.join(', ') })
            : toMessage(caught),
        );
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="danger">
          <Trash2 aria-hidden />
          {t('settings.deleteButton')}
        </Button>
      </DialogTrigger>
      <DialogContent
        title={t('settings.deleteTitle')}
        description={t('settings.deleteLead')}
        closeLabel={t('common.close')}
      >
        <form onSubmit={submit} className="grid gap-4">
          <Field label={t('settings.deleteConfirmLabel', { word: DELETE_ACCOUNT_CONFIRMATION })}>
            {(props) => (
              <Input
                {...props}
                value={confirmation}
                autoComplete="off"
                className="font-mono"
                onChange={(event) => setConfirmation(event.target.value)}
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
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              variant="danger"
              loading={pending}
              disabled={confirmation !== DELETE_ACCOUNT_CONFIRMATION}
            >
              {t('settings.deleteButton')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
