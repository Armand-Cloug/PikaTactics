'use client';

import { ATTENDANCES, type Attendance } from '@pika-tactics/validation';
import {
  Avatar,
  Badge,
  Button,
  Callout,
  Dialog,
  DialogContent,
  DialogTrigger,
  Field,
  NativeSelect,
  Panel,
  PanelBody,
  PanelHeader,
  Textarea,
} from '@pika-tactics/ui';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { apiFetch } from '@/lib/api-client';
import type { TeamMemberView, TrainingParticipantView } from '@/lib/api-types';
import { AVAILABILITY_TONE, textOrNull } from '../events/event-meta';
import { ParticipantsDialog } from '../events/participants-dialog';
import { useMutation } from '../events/use-mutation';

/**
 * Participants : réponses visibles de l'équipe ; présence et évaluation
 * visibles du joueur concerné et de l'encadrement (filtré par l'API).
 */
export function SessionParticipants({
  sessionId,
  participants,
  members,
  canManage,
  myMemberId,
}: {
  sessionId: string;
  participants: TrainingParticipantView[];
  members: TeamMemberView[] | null;
  canManage: boolean;
  myMemberId: string;
}) {
  const t = useTranslations('training.participants');
  const te = useTranslations('events');
  const url = `/api/v1/training-sessions/${sessionId}`;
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
              <li key={entry.member.id} className="flex flex-wrap items-start gap-3 py-2.5">
                <Avatar src={entry.member.user.avatarUrl} name={entry.member.user.name} size={28} />
                <div className="min-w-0 flex-1">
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
                  {entry.evaluation &&
                  (entry.evaluation.attendance ||
                    entry.evaluation.rating ||
                    entry.evaluation.feedback) ? (
                    <div className="mt-1 space-y-0.5 rounded-sm border-l-2 border-accent/60 pl-2">
                      <p className="flex flex-wrap gap-1.5">
                        {entry.evaluation.attendance ? (
                          <Badge>{t(`attendance.${entry.evaluation.attendance}`)}</Badge>
                        ) : null}
                        {entry.evaluation.rating ? (
                          <Badge tone="accent">
                            {t('rated', { rating: entry.evaluation.rating })}
                          </Badge>
                        ) : null}
                      </p>
                      {entry.evaluation.feedback ? (
                        <p className="whitespace-pre-line text-xs text-fg-2">
                          {entry.evaluation.feedback}
                        </p>
                      ) : null}
                      <p className="text-[0.6875rem] text-fg-3">{t('privateNote')}</p>
                    </div>
                  ) : null}
                </div>
                {canManage ? <EvaluateDialog url={url} participant={entry} /> : null}
              </li>
            ))}
          </ul>
        )}
      </PanelBody>
    </Panel>
  );
}

function EvaluateDialog({
  url,
  participant,
}: {
  url: string;
  participant: TrainingParticipantView;
}) {
  const t = useTranslations('training.participants');
  const tp = useTranslations('training.plan');
  const tc = useTranslations('common');
  const [open, setOpen] = useState(false);
  const initial = participant.evaluation;
  const [attendance, setAttendance] = useState<Attendance | ''>(initial?.attendance ?? '');
  const [rating, setRating] = useState(initial?.rating ? String(initial.rating) : '');
  const [feedback, setFeedback] = useState(initial?.feedback ?? '');
  const { pending, error, run } = useMutation();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label={t('evaluate', { name: participant.member.user.name })}
        >
          {t('evaluateShort')}
        </Button>
      </DialogTrigger>
      <DialogContent
        title={participant.member.user.name}
        description={t('evaluateHint')}
        closeLabel={tc('close')}
      >
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            run(
              () =>
                apiFetch(`${url}/participants/${participant.member.id}`, {
                  method: 'PATCH',
                  json: {
                    attendance: attendance || null,
                    rating: rating ? Number(rating) : null,
                    feedback: textOrNull(feedback),
                  },
                }),
              { onDone: () => setOpen(false) },
            );
          }}
        >
          <Field label={t('attendanceLabel')}>
            {(props) => (
              <NativeSelect
                {...props}
                value={attendance}
                onChange={(event) => setAttendance(event.target.value as Attendance | '')}
              >
                <option value="">{t('notRecorded')}</option>
                {ATTENDANCES.map((value) => (
                  <option key={value} value={value}>
                    {t(`attendance.${value}`)}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
          <Field label={tp('rating')} hint={tp('ratingScale')}>
            {(props) => (
              <NativeSelect
                {...props}
                value={rating}
                onChange={(event) => setRating(event.target.value)}
              >
                <option value="">{tp('noRating')}</option>
                {([1, 2, 3, 4, 5] as const).map((value) => (
                  <option key={value} value={value}>
                    {tp(`scale.${value}`)}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
          <Field label={t('feedback')} hint={t('feedbackHint')}>
            {(props) => (
              <Textarea
                {...props}
                maxLength={1000}
                value={feedback}
                onChange={(event) => setFeedback(event.target.value)}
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
            <Button type="submit" variant="primary" disabled={pending}>
              {tc('save')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
