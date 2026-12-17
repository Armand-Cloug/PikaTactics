'use client';

import { PLATFORM_ROLES, type PlatformPermission, type PlatformRole } from '@pika-tactics/types';
import {
  Button,
  Callout,
  Dialog,
  DialogContent,
  DialogTrigger,
  Field,
  NativeSelect,
  Textarea,
} from '@pika-tactics/ui';
import { useTranslations } from 'next-intl';
import { useState, useTransition, type FormEvent } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';

interface Props {
  userId: string;
  name: string;
  role: PlatformRole;
  banned: boolean;
  isSelf: boolean;
  permissions: PlatformPermission[];
}

export function UserActions({ userId, name, role, banned, isSelf, permissions }: Props) {
  const t = useTranslations();
  const toMessage = useErrorMessage();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  if (isSelf) return <span className="text-xs text-fg-3">{t('admin.you')}</span>;

  function call(path: string, method: 'POST' | 'PATCH', json?: unknown, after?: () => void) {
    setError(null);
    startTransition(async () => {
      try {
        await apiFetch(path, { method, json });
        after?.();
        router.refresh();
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  function ban(event: FormEvent) {
    event.preventDefault();
    call(`/api/v1/admin/users/${userId}/ban`, 'POST', { reason }, () => setOpen(false));
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {permissions.includes('admin.roles.manage') && !banned ? (
        <NativeSelect
          aria-label={t('admin.changeRole')}
          value={role}
          disabled={pending}
          className="h-8 w-40 text-sm"
          onChange={(event) =>
            call(`/api/v1/admin/users/${userId}/role`, 'PATCH', { role: event.target.value })
          }
        >
          {PLATFORM_ROLES.map((option) => (
            <option key={option} value={option}>
              {t(`admin.platformRoles.${option}`)}
            </option>
          ))}
        </NativeSelect>
      ) : null}
      {permissions.includes('admin.users.ban') ? (
        banned ? (
          <Button
            size="sm"
            variant="outline"
            loading={pending}
            onClick={() => call(`/api/v1/admin/users/${userId}/unban`, 'POST')}
          >
            {t('admin.unban')}
          </Button>
        ) : role !== 'ADMIN' ? (
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button size="sm" variant="danger">
                {t('admin.ban')}
              </Button>
            </DialogTrigger>
            <DialogContent
              title={t('admin.banTitle', { name })}
              description={t('admin.banDescription')}
              closeLabel={t('common.close')}
            >
              <form onSubmit={ban} className="grid gap-4">
                <Field label={t('admin.banReason')}>
                  {(props) => (
                    <Textarea
                      {...props}
                      value={reason}
                      minLength={3}
                      maxLength={500}
                      required
                      onChange={(event) => setReason(event.target.value)}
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
                    disabled={reason.trim().length < 3}
                  >
                    {t('admin.ban')}
                  </Button>
                </div>
              </form>
            </DialogContent>
          </Dialog>
        ) : null
      ) : null}
      {error && !open ? (
        <p role="alert" className="w-full text-right text-xs text-red-300">
          {error}
        </p>
      ) : null}
    </div>
  );
}
