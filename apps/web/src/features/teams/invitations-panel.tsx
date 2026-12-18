'use client';

import { canAssignTeamRole, TEAM_ROLES, type TeamRole } from '@pika-tactics/types';
import {
  Badge,
  Button,
  Callout,
  Field,
  Input,
  NativeSelect,
  Panel,
  PanelBody,
  PanelHeader,
} from '@pika-tactics/ui';
import { Check, Copy, Link2, X } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useState, useTransition, type FormEvent } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type { InvitationStatus, TeamInvitationView } from '@/lib/api-types';

const DURATIONS = [1, 24, 72, 168] as const;
const USES = [1, 5, 10, 25, 50] as const;
const STATUS_TONE: Record<InvitationStatus, 'success' | 'neutral' | 'danger'> = {
  active: 'success',
  used: 'neutral',
  expired: 'neutral',
  revoked: 'danger',
};

/**
 * Invitations par lien. Le lien n'est affiché qu'une fois : le serveur n'en
 * garde qu'une empreinte. Le jeton est placé après `#` : il n'est jamais
 * envoyé dans une URL au serveur (ni journalisé).
 */
export function InvitationsPanel({
  slug,
  myRole,
  invitations,
}: {
  slug: string;
  myRole: TeamRole;
  invitations: TeamInvitationView[];
}) {
  const t = useTranslations('teams.invitations');
  const tr = useTranslations('teams.roles');
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  const toMessage = useErrorMessage();
  const roles = TEAM_ROLES.filter((role) => canAssignTeamRole(myRole, role)).reverse();
  const [role, setRole] = useState<TeamRole>(
    roles.includes('PLAYER') ? 'PLAYER' : (roles[0] ?? 'SUBSTITUTE'),
  );
  const [hours, setHours] = useState<number>(72);
  const [maxUses, setMaxUses] = useState<number>(1);
  const [steamId, setSteamId] = useState('');
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function create(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setCopied(false);
    startTransition(async () => {
      try {
        const result = await apiFetch<{ token: string }>(`/api/v1/teams/${slug}/invitations`, {
          method: 'POST',
          json: {
            role,
            expiresInHours: hours,
            maxUses,
            ...(steamId.trim() ? { steamId64: steamId.trim() } : {}),
          },
        });
        setLink(`${window.location.origin}/${locale}/invite#${result.token}`);
        setSteamId('');
        router.refresh();
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  function revoke(id: string) {
    setError(null);
    startTransition(async () => {
      try {
        await apiFetch(`/api/v1/teams/${slug}/invitations/${id}`, { method: 'DELETE' });
        router.refresh();
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Panel>
      <PanelHeader title={t('title')} />
      <PanelBody className="space-y-4">
        <form onSubmit={create} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" noValidate>
          <Field label={t('role')}>
            {(props) => (
              <NativeSelect
                {...props}
                value={role}
                onChange={(event) => setRole(event.target.value as TeamRole)}
              >
                {roles.map((candidate) => (
                  <option key={candidate} value={candidate}>
                    {tr(candidate)}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
          <Field label={t('duration')}>
            {(props) => (
              <NativeSelect
                {...props}
                value={hours}
                onChange={(event) => setHours(Number(event.target.value))}
              >
                {DURATIONS.map((value) => (
                  <option key={value} value={value}>
                    {t(`durations.${value}`)}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
          <Field label={t('uses')}>
            {(props) => (
              <NativeSelect
                {...props}
                value={maxUses}
                onChange={(event) => setMaxUses(Number(event.target.value))}
              >
                {USES.map((value) => (
                  <option key={value} value={value}>
                    {t('usesValue', { count: value })}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
          <Field label={t('steamId')} hint={t('steamIdHint')}>
            {(props) => (
              <Input
                {...props}
                inputMode="numeric"
                maxLength={20}
                value={steamId}
                placeholder="7656119…"
                onChange={(event) => setSteamId(event.target.value.replace(/\D/g, ''))}
              />
            )}
          </Field>
          <div className="sm:col-span-2 xl:col-span-4">
            <Button type="submit" variant="primary" loading={pending}>
              <Link2 aria-hidden />
              {t('create')}
            </Button>
          </div>
        </form>

        {error ? (
          <Callout tone="danger" role="alert">
            {error}
          </Callout>
        ) : null}
        {link ? (
          <Callout tone="success" role="status">
            <p className="mb-2">{t('linkOnce')}</p>
            <div className="flex gap-2">
              <Input
                readOnly
                aria-label={t('link')}
                value={link}
                onFocus={(event) => event.target.select()}
                className="font-mono text-xs"
              />
              <Button variant="secondary" onClick={() => void copy()}>
                {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
                {copied ? t('copied') : t('copy')}
              </Button>
            </div>
          </Callout>
        ) : null}

        {invitations.length === 0 ? (
          <p className="text-sm text-fg-2">{t('empty')}</p>
        ) : (
          <ul aria-label={t('list')} className="grid gap-2">
            {invitations.map((invitation) => (
              <li
                key={invitation.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-line bg-bg-2 px-3 py-2 text-sm"
              >
                <Badge tone={STATUS_TONE[invitation.status]}>
                  {t(`status.${invitation.status}`)}
                </Badge>
                <span className="font-medium text-fg">{tr(invitation.role)}</span>
                <span className="font-mono text-xs text-fg-2">
                  {t('usage', { uses: invitation.uses, max: invitation.maxUses })}
                </span>
                {invitation.steamId64 ? (
                  <span className="font-mono text-xs text-fg-2">
                    {t('reserved', { id: invitation.steamId64 })}
                  </span>
                ) : null}
                <span className="text-xs text-fg-3">
                  {t('expires', {
                    date: format.dateTime(new Date(invitation.expiresAt), {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    }),
                  })}
                  {invitation.createdBy ? ` · ${invitation.createdBy.name}` : ''}
                </span>
                {invitation.status === 'active' ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="ml-auto"
                    disabled={pending}
                    onClick={() => revoke(invitation.id)}
                  >
                    <X aria-hidden />
                    {t('revoke')}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </PanelBody>
    </Panel>
  );
}
