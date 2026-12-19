'use client';

import { Avatar, Button, Callout, Dialog, DialogContent, DialogTrigger } from '@pika-tactics/ui';
import { UserPlus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { apiFetch } from '@/lib/api-client';
import type { TeamMemberView } from '@/lib/api-types';
import { useMutation } from './use-mutation';

/** Convocation (encadrement) : liste complète des participants. */
export function ParticipantsDialog({
  url,
  members,
  selected,
}: {
  url: string;
  members: TeamMemberView[];
  selected: string[];
}) {
  const t = useTranslations('events');
  const tc = useTranslations('common');
  const tRoles = useTranslations('teams.roles');
  const [open, setOpen] = useState(false);
  const [ids, setIds] = useState<string[]>(selected);
  const { pending, error, run } = useMutation();

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setIds(selected);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm">
          <UserPlus aria-hidden />
          {t('editParticipants')}
        </Button>
      </DialogTrigger>
      <DialogContent
        title={t('editParticipants')}
        description={t('participantsHint')}
        closeLabel={tc('close')}
      >
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            run(
              () => apiFetch(`${url}/participants`, { method: 'PUT', json: { memberIds: ids } }),
              { onDone: () => setOpen(false) },
            );
          }}
        >
          <fieldset className="space-y-1">
            <legend className="sr-only">{t('participants')}</legend>
            {members.map((member) => {
              const checked = ids.includes(member.id);
              return (
                <label
                  key={member.id}
                  className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 hover:bg-raised"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setIds(checked ? ids.filter((id) => id !== member.id) : [...ids, member.id])
                    }
                    className="size-4 accent-[var(--color-accent)]"
                  />
                  <Avatar src={member.user.avatarUrl} name={member.user.name} size={24} />
                  <span className="min-w-0 flex-1 truncate text-sm text-fg">
                    {member.user.name}
                  </span>
                  <span className="text-xs text-fg-3">{tRoles(member.role)}</span>
                </label>
              );
            })}
          </fieldset>
          <p className="font-mono text-xs text-fg-2">
            {t('participantsSelected', { count: ids.length })}
          </p>
          {error ? (
            <Callout tone="danger" role="alert">
              {error}
            </Callout>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              {tc('cancel')}
            </Button>
            <Button type="submit" variant="primary" disabled={pending}>
              {pending ? tc('saving') : tc('save')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
