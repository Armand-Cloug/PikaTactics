'use client';

import {
  Button,
  Callout,
  Dialog,
  DialogContent,
  DialogTrigger,
  Field,
  Input,
  NativeSelect,
} from '@pika-tactics/ui';
import { Crown, LogOut, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type { TeamMemberView } from '@/lib/api-types';

export function TeamDangerZone({
  slug,
  name,
  canDelete,
  isOwner,
  members,
}: {
  slug: string;
  name: string;
  canDelete: boolean;
  isOwner: boolean;
  /** Membres pouvant recevoir la propriété (hors propriétaire). */
  members: TeamMemberView[];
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
        {isOwner && members.length > 0 ? <TransferOwnership slug={slug} members={members} /> : null}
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

function TransferOwnership({ slug, members }: { slug: string; members: TeamMemberView[] }) {
  const t = useTranslations('teams.transfer');
  const tc = useTranslations('common');
  const tr = useTranslations('teams.roles');
  const router = useRouter();
  const toMessage = useErrorMessage();
  const [open, setOpen] = useState(false);
  const [memberId, setMemberId] = useState(members[0]?.id ?? '');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      try {
        await apiFetch(`/api/v1/teams/${slug}/ownership`, {
          method: 'POST',
          json: { memberId, confirmation },
        });
        setOpen(false);
        router.refresh();
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="secondary">
          <Crown aria-hidden />
          {t('action')}
        </Button>
      </DialogTrigger>
      <DialogContent title={t('title')} description={t('description')} closeLabel={tc('close')}>
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <Field label={t('newOwner')}>
            {(props) => (
              <NativeSelect
                {...props}
                value={memberId}
                onChange={(event) => setMemberId(event.target.value)}
              >
                {members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {`${member.user.name} (${tr(member.role)})`}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
          <Field label={t('confirm', { slug })}>
            {(props) => (
              <Input
                {...props}
                value={confirmation}
                autoComplete="off"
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
              {tc('cancel')}
            </Button>
            <Button
              type="submit"
              variant="danger"
              loading={pending}
              disabled={confirmation !== slug || !memberId}
            >
              {t('submit')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
