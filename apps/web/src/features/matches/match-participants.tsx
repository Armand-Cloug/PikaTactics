'use client';

import { Avatar, Badge, Button, Input, Panel, PanelBody, PanelHeader } from '@pika-tactics/ui';
import { Check, Pencil } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { apiFetch } from '@/lib/api-client';
import type { MatchDetail, TeamMemberView } from '@/lib/api-types';
import { AVAILABILITY_TONE, textOrNull } from '../events/event-meta';
import { ParticipantsDialog } from '../events/participants-dialog';
import { useMutation } from '../events/use-mutation';

/** Roster du match : disponibilités et répartition des responsabilités (encadrement). */
export function MatchParticipants({
  matchId,
  participants,
  members,
  canManage,
  myMemberId,
}: {
  matchId: string;
  participants: MatchDetail['participants'];
  members: TeamMemberView[] | null;
  canManage: boolean;
  myMemberId: string;
}) {
  const t = useTranslations('matches.participants');
  const te = useTranslations('events');
  const url = `/api/v1/matches/${matchId}`;
  return (
    <Panel aria-label={t('title')}>
      <PanelHeader
        title={t('title')}
        actions={
          canManage && members ? (
            <ParticipantsDialog
              url={url}
              members={members}
              selected={participants.map((entry) => entry.member.id)}
            />
          ) : null
        }
      />
      <PanelBody>
        {participants.length === 0 ? (
          <p className="text-sm text-fg-2">{t('empty')}</p>
        ) : (
          <ul className="divide-y divide-line">
            {participants.map((entry) => (
              <li key={entry.member.id} className="flex items-start gap-3 py-2.5">
                <Avatar src={entry.member.user.avatarUrl} name={entry.member.user.name} size={28} />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-sm font-medium text-fg">
                      {entry.member.user.name}
                    </span>
                    {entry.member.id === myMemberId ? <Badge>{t('you')}</Badge> : null}
                    <Badge tone={AVAILABILITY_TONE[entry.availability]}>
                      {te(`availabilityShort.${entry.availability}`)}
                    </Badge>
                  </p>
                  {entry.availabilityNote ? (
                    <p className="text-xs text-fg-2">{entry.availabilityNote}</p>
                  ) : null}
                  <Responsibility
                    url={`${url}/participants/${entry.member.id}`}
                    value={entry.responsibility}
                    name={entry.member.user.name}
                    canManage={canManage}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </PanelBody>
    </Panel>
  );
}

function Responsibility({
  url,
  value,
  name,
  canManage,
}: {
  url: string;
  value: string | null;
  name: string;
  canManage: boolean;
}) {
  const t = useTranslations('matches.participants');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? '');
  const { pending, error, run } = useMutation();
  if (editing) {
    return (
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          run(
            () => apiFetch(url, { method: 'PATCH', json: { responsibility: textOrNull(draft) } }),
            { onDone: () => setEditing(false) },
          );
        }}
      >
        <Input
          aria-label={t('responsibilityFor', { name })}
          className="h-9 text-sm"
          maxLength={160}
          value={draft}
          placeholder={t('responsibilityPlaceholder')}
          onChange={(event) => setDraft(event.target.value)}
        />
        <Button
          type="submit"
          size="icon"
          variant="secondary"
          aria-label={t('save')}
          disabled={pending}
        >
          <Check aria-hidden />
        </Button>
        {error ? (
          <span role="alert" className="self-center text-xs text-red-300">
            {error}
          </span>
        ) : null}
      </form>
    );
  }
  return (
    <p className="flex items-center gap-2 text-xs text-fg-2">
      <span>
        {value ? t('responsibility', { value }) : canManage ? t('noResponsibility') : null}
      </span>
      {canManage ? (
        <Button
          size="icon"
          variant="ghost"
          className="size-7"
          aria-label={t('responsibilityFor', { name })}
          onClick={() => {
            setDraft(value ?? '');
            setEditing(true);
          }}
        >
          <Pencil aria-hidden />
        </Button>
      ) : null}
    </p>
  );
}
