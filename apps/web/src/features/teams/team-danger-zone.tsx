'use client';

import { Button, Callout, Dialog, DialogContent, DialogTrigger } from '@pika-tactics/ui';
import { LogOut, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';

export function TeamDangerZone({
  slug,
  name,
  canDelete,
  isOwner,
}: {
  slug: string;
  name: string;
  canDelete: boolean;
  isOwner: boolean;
}) {
  const t = useTranslations();
  const toMessage = useErrorMessage();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function run(path: string) {
    setError(null);
    startTransition(async () => {
      try {
        await apiFetch(path, { method: 'DELETE' });
        router.push('/teams');
        router.refresh();
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  return (
    <div className="space-y-3">
      {error ? (
        <Callout tone="danger" role="alert">
          {error}
        </Callout>
      ) : null}
      {isOwner ? <p className="text-sm text-fg-2">{t('teams.ownerCannotLeave')}</p> : null}
      <div className="flex flex-wrap gap-2">
        {!isOwner ? (
          <ConfirmButton
            label={t('teams.leave')}
            message={t('teams.leaveConfirm')}
            icon={<LogOut aria-hidden />}
            pending={pending}
            onConfirm={() => run(`/api/v1/teams/${slug}/members/me`)}
          />
        ) : null}
        {canDelete ? (
          <ConfirmButton
            label={t('teams.deleteTeam')}
            message={t('teams.deleteConfirm', { name })}
            icon={<Trash2 aria-hidden />}
            pending={pending}
            onConfirm={() => run(`/api/v1/teams/${slug}`)}
          />
        ) : null}
      </div>
    </div>
  );
}

function ConfirmButton({
  label,
  message,
  icon,
  pending,
  onConfirm,
}: {
  label: string;
  message: string;
  icon: React.ReactNode;
  pending: boolean;
  onConfirm: () => void;
}) {
  const t = useTranslations('common');
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="danger">
          {icon}
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent title={label} description={message} closeLabel={t('close')}>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setOpen(false)}>
            {t('cancel')}
          </Button>
          <Button
            variant="danger"
            loading={pending}
            onClick={() => {
              onConfirm();
              setOpen(false);
            }}
          >
            {t('confirm')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
