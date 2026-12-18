'use client';

import {
  Avatar,
  Badge,
  Button,
  Callout,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  NativeSelect,
  Panel,
  PanelBody,
  PanelHeader,
} from '@pika-tactics/ui';
import { Pencil, Plus, Trash2, Users } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, useTransition, type FormEvent } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type { RosterSlot, RosterView, TeamMemberView } from '@/lib/api-types';

const SLOTS: RosterSlot[] = ['STARTER', 'SUBSTITUTE', 'STAFF'];
const MAX_ROSTERS = 5;
const MAX_MEMBERS = 12;
const MAX_STARTERS = 5;

/** Rosters : titulaires, remplaçants et encadrement, plusieurs par équipe. */
export function RostersPanel({
  slug,
  rosters,
  members,
  canManage,
}: {
  slug: string;
  rosters: RosterView[];
  members: TeamMemberView[];
  canManage: boolean;
}) {
  const t = useTranslations('teams.rosters');
  const ti = useTranslations('teams.inGame');
  const [editing, setEditing] = useState<RosterView | 'new' | null>(null);

  return (
    <Panel>
      <PanelHeader
        title={t('title')}
        actions={
          canManage && rosters.length < MAX_ROSTERS ? (
            <Button size="sm" variant="secondary" onClick={() => setEditing('new')}>
              <Plus aria-hidden />
              {t('create')}
            </Button>
          ) : null
        }
      />
      <PanelBody>
        {rosters.length === 0 ? (
          <EmptyState
            icon={<Users />}
            title={t('emptyTitle')}
            description={canManage ? t('emptyManage') : t('emptyText')}
          />
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {rosters.map((roster) => (
              <li key={roster.id} className="rounded-md border border-line bg-bg-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate font-display text-lg font-bold uppercase tracking-wide">
                      {roster.name}
                    </h3>
                    {roster.description ? (
                      <p className="text-sm text-fg-2">{roster.description}</p>
                    ) : null}
                  </div>
                  {canManage ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={t('edit', { name: roster.name })}
                      onClick={() => setEditing(roster)}
                    >
                      <Pencil aria-hidden />
                    </Button>
                  ) : null}
                </div>
                {SLOTS.map((slot) => {
                  const entries = roster.members.filter((entry) => entry.slot === slot);
                  if (entries.length === 0) return null;
                  return (
                    <div key={slot} className="mt-3">
                      <p className="eyebrow mb-1">{t(`slots.${slot}`)}</p>
                      <ul className="grid gap-1">
                        {entries.map(({ member }) => (
                          <li key={member.id} className="flex items-center gap-2 text-sm">
                            <Avatar src={member.user.avatarUrl} name={member.user.name} size={22} />
                            <span className="truncate">{member.user.name}</span>
                            <span className="flex flex-wrap gap-1">
                              {member.inGameRoles.map((role) => (
                                <Badge key={role} tone="violet">
                                  {ti(role)}
                                </Badge>
                              ))}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </li>
            ))}
          </ul>
        )}
      </PanelBody>
      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        {editing ? (
          <RosterDialog
            slug={slug}
            roster={editing === 'new' ? null : editing}
            members={members}
            onDone={() => setEditing(null)}
          />
        ) : null}
      </Dialog>
    </Panel>
  );
}

function RosterDialog({
  slug,
  roster,
  members,
  onDone,
}: {
  slug: string;
  roster: RosterView | null;
  members: TeamMemberView[];
  onDone: () => void;
}) {
  const t = useTranslations('teams.rosters');
  const tc = useTranslations('common');
  const router = useRouter();
  const toMessage = useErrorMessage();
  const [name, setName] = useState(roster?.name ?? '');
  const [description, setDescription] = useState(roster?.description ?? '');
  const [slots, setSlots] = useState<Record<string, RosterSlot | ''>>(() =>
    Object.fromEntries(
      members.map((member) => [
        member.id,
        roster?.members.find((entry) => entry.member.id === member.id)?.slot ?? '',
      ]),
    ),
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const chosen = members
    .filter((member) => slots[member.id])
    .map((member) => ({ memberId: member.id, slot: slots[member.id] as RosterSlot }));
  const starters = chosen.filter((entry) => entry.slot === 'STARTER').length;
  const invalid = !name.trim() || chosen.length > MAX_MEMBERS || starters > MAX_STARTERS;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (invalid) return;
    setError(null);
    startTransition(async () => {
      try {
        const body = { name, description: description.trim() || null, members: chosen };
        if (roster) {
          await apiFetch(`/api/v1/teams/${slug}/rosters/${roster.id}`, {
            method: 'PATCH',
            json: body,
          });
        } else {
          await apiFetch(`/api/v1/teams/${slug}/rosters`, {
            method: 'POST',
            json: { ...body, description: body.description ?? undefined },
          });
        }
        router.refresh();
        onDone();
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  function remove() {
    if (!roster) return;
    setError(null);
    startTransition(async () => {
      try {
        await apiFetch(`/api/v1/teams/${slug}/rosters/${roster.id}`, { method: 'DELETE' });
        router.refresh();
        onDone();
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  return (
    <DialogContent
      title={roster ? t('editTitle') : t('createTitle')}
      description={t('dialogDescription', { members: MAX_MEMBERS, starters: MAX_STARTERS })}
      closeLabel={tc('close')}
    >
      <form onSubmit={submit} className="grid gap-4" noValidate>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('name')}>
            {(props) => (
              <Input
                {...props}
                value={name}
                maxLength={40}
                onChange={(event) => setName(event.target.value)}
              />
            )}
          </Field>
          <Field label={t('description')}>
            {(props) => (
              <Input
                {...props}
                value={description}
                maxLength={200}
                onChange={(event) => setDescription(event.target.value)}
              />
            )}
          </Field>
        </div>
        <fieldset className="grid max-h-[45dvh] gap-1.5 overflow-y-auto pr-1">
          <legend className="mb-1 text-sm font-medium text-fg">{t('members')}</legend>
          {members.map((member) => (
            <label
              key={member.id}
              className="flex items-center justify-between gap-3 rounded-md border border-line bg-bg-2 px-3 py-1.5 text-sm"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Avatar src={member.user.avatarUrl} name={member.user.name} size={22} />
                <span className="truncate">{member.user.name}</span>
              </span>
              <NativeSelect
                aria-label={t('slotOf', { name: member.user.name })}
                value={slots[member.id] ?? ''}
                className="h-8 w-auto text-sm"
                onChange={(event) =>
                  setSlots({ ...slots, [member.id]: event.target.value as RosterSlot | '' })
                }
              >
                <option value="">{t('notInRoster')}</option>
                {SLOTS.map((slot) => (
                  <option key={slot} value={slot}>
                    {t(`slots.${slot}`)}
                  </option>
                ))}
              </NativeSelect>
            </label>
          ))}
        </fieldset>
        <p className="font-mono text-xs text-fg-2" aria-live="polite">
          {t('count', { count: chosen.length, starters })}
        </p>
        {starters > MAX_STARTERS ? (
          <Callout tone="warning">{t('tooManyStarters', { max: MAX_STARTERS })}</Callout>
        ) : null}
        {error ? (
          <Callout tone="danger" role="alert">
            {error}
          </Callout>
        ) : null}
        <div className="flex flex-wrap justify-between gap-2">
          {roster ? (
            <Button type="button" variant="danger" disabled={pending} onClick={remove}>
              <Trash2 aria-hidden />
              {t('delete')}
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={onDone}>
              {tc('cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={pending} disabled={invalid}>
              {tc('save')}
            </Button>
          </div>
        </div>
      </form>
    </DialogContent>
  );
}
