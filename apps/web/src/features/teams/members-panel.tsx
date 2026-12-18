'use client';

import {
  canAssignTeamRole,
  canManageMember,
  IN_GAME_ROLES,
  TEAM_ROLES,
  type InGameRole,
  type TeamPermission,
  type TeamRole,
} from '@pika-tactics/types';
import {
  Avatar,
  Badge,
  Button,
  Callout,
  Dialog,
  DialogContent,
  NativeSelect,
  Panel,
  PanelHeader,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  cn,
} from '@pika-tactics/ui';
import { Pencil, UserMinus } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type { TeamMemberView } from '@/lib/api-types';

/**
 * Membres de l'équipe. L'interface ne propose que les actions permises
 * (rang, permissions) ; l'API refait chaque contrôle.
 */
export function MembersPanel({
  slug,
  members,
  myRole,
  myMemberId,
  permissions,
}: {
  slug: string;
  members: TeamMemberView[];
  myRole: TeamRole;
  myMemberId: string | null;
  permissions: TeamPermission[];
}) {
  const t = useTranslations('teams');
  const tc = useTranslations('common');
  const format = useFormatter();
  const router = useRouter();
  const toMessage = useErrorMessage();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState<TeamMemberView | null>(null);
  const [removing, setRemoving] = useState<TeamMemberView | null>(null);
  const canEditInGame = permissions.includes('team.rosters.manage');
  const assignable = TEAM_ROLES.filter((role) => canAssignTeamRole(myRole, role));

  function run(action: () => Promise<unknown>, after?: () => void) {
    setError(null);
    startTransition(async () => {
      try {
        await action();
        after?.();
        router.refresh();
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  const memberUrl = (id: string) => `/api/v1/teams/${slug}/members/${id}`;

  return (
    <Panel>
      <PanelHeader
        title={t('membersTitle')}
        actions={<span className="font-mono text-xs text-fg-2">{members.length}</span>}
      />
      {error ? (
        <div className="px-4 pt-3">
          <Callout tone="danger" role="alert">
            {error}
          </Callout>
        </div>
      ) : null}
      <Table>
        <THead>
          <tr>
            <TH>{t('member')}</TH>
            <TH className="hidden sm:table-cell">{t('inGameRoles')}</TH>
            <TH className="hidden md:table-cell">{t('joined')}</TH>
            <TH className="w-px">{t('teamRole')}</TH>
          </tr>
        </THead>
        <TBody>
          {members.map((member) => {
            const self = member.id === myMemberId;
            const manageable = !self && canManageMember(myRole, member.role);
            const roles = manageable
              ? [...new Set([member.role, ...assignable])].sort(
                  (a, b) => TEAM_ROLES.indexOf(a) - TEAM_ROLES.indexOf(b),
                )
              : [];
            return (
              <TR key={member.id}>
                <TD>
                  <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <Avatar src={member.user.avatarUrl} name={member.user.name} size={28} />
                    <span className="truncate font-medium">{member.user.name}</span>
                    {self ? <Badge>{t('you')}</Badge> : null}
                  </span>
                </TD>
                <TD className="hidden sm:table-cell">
                  {member.inGameRoles.length ? (
                    <span className="flex flex-wrap gap-1">
                      {member.inGameRoles.map((role) => (
                        <Badge key={role} tone="violet">
                          {t(`inGame.${role}`)}
                        </Badge>
                      ))}
                    </span>
                  ) : (
                    <span className="text-fg-3">{t('none')}</span>
                  )}
                </TD>
                <TD className="hidden text-fg-2 md:table-cell">
                  {format.dateTime(new Date(member.joinedAt), { dateStyle: 'medium' })}
                </TD>
                <TD>
                  <span className="flex flex-wrap items-center justify-end gap-1 sm:flex-nowrap">
                    {manageable ? (
                      <NativeSelect
                        aria-label={t('roleOf', { name: member.user.name })}
                        value={member.role}
                        disabled={pending}
                        className="h-8 w-auto text-sm"
                        onChange={(event) =>
                          run(() =>
                            apiFetch(memberUrl(member.id), {
                              method: 'PATCH',
                              json: { role: event.target.value },
                            }),
                          )
                        }
                      >
                        {roles.map((role) => (
                          <option key={role} value={role}>
                            {t(`roles.${role}`)}
                          </option>
                        ))}
                      </NativeSelect>
                    ) : (
                      <Badge tone={member.role === 'OWNER' ? 'accent' : 'neutral'}>
                        {t(`roles.${member.role}`)}
                      </Badge>
                    )}
                    {self || canEditInGame ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={t('editInGame', { name: member.user.name })}
                        onClick={() => setEditing(member)}
                      >
                        <Pencil aria-hidden />
                      </Button>
                    ) : null}
                    {manageable ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={t('remove', { name: member.user.name })}
                        onClick={() => setRemoving(member)}
                      >
                        <UserMinus aria-hidden />
                      </Button>
                    ) : null}
                  </span>
                </TD>
              </TR>
            );
          })}
        </TBody>
      </Table>

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        {editing ? (
          <DialogContent
            title={t('inGameTitle', { name: editing.user.name })}
            description={t('inGameDescription')}
            closeLabel={tc('close')}
          >
            <InGameRolesForm
              initial={editing.inGameRoles}
              pending={pending}
              onCancel={() => setEditing(null)}
              onSubmit={(inGameRoles) =>
                run(
                  () => apiFetch(memberUrl(editing.id), { method: 'PATCH', json: { inGameRoles } }),
                  () => setEditing(null),
                )
              }
            />
          </DialogContent>
        ) : null}
      </Dialog>

      <Dialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        {removing ? (
          <DialogContent
            title={t('removeTitle')}
            description={t('removeConfirm', { name: removing.user.name })}
            closeLabel={tc('close')}
          >
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setRemoving(null)}>
                {tc('cancel')}
              </Button>
              <Button
                variant="danger"
                loading={pending}
                onClick={() =>
                  run(
                    () => apiFetch(memberUrl(removing.id), { method: 'DELETE' }),
                    () => setRemoving(null),
                  )
                }
              >
                {t('removeTitle')}
              </Button>
            </div>
          </DialogContent>
        ) : null}
      </Dialog>
    </Panel>
  );
}

function InGameRolesForm({
  initial,
  pending,
  onCancel,
  onSubmit,
}: {
  initial: InGameRole[];
  pending: boolean;
  onCancel: () => void;
  onSubmit: (roles: InGameRole[]) => void;
}) {
  const t = useTranslations('teams');
  const tc = useTranslations('common');
  const [roles, setRoles] = useState<InGameRole[]>(initial);
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(IN_GAME_ROLES.filter((role) => roles.includes(role)));
      }}
    >
      <fieldset className="flex flex-wrap gap-2">
        <legend className="sr-only">{t('inGameRoles')}</legend>
        {IN_GAME_ROLES.map((role) => {
          const checked = roles.includes(role);
          return (
            <label
              key={role}
              className={cn(
                'flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent',
                checked ? 'border-accent bg-accent/15 text-fg' : 'border-line text-fg-2',
              )}
            >
              <input
                type="checkbox"
                className="sr-only"
                checked={checked}
                onChange={() =>
                  setRoles(checked ? roles.filter((item) => item !== role) : [...roles, role])
                }
              />
              {t(`inGame.${role}`)}
            </label>
          );
        })}
      </fieldset>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          {tc('cancel')}
        </Button>
        <Button type="submit" variant="primary" loading={pending}>
          {tc('save')}
        </Button>
      </div>
    </form>
  );
}
