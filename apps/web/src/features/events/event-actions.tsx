'use client';

import {
  Button,
  Callout,
  Dialog,
  DialogContent,
  DialogTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Panel,
  PanelBody,
  PanelHeader,
  Textarea,
} from '@pika-tactics/ui';
import { CalendarPlus, ChevronDown, Pencil, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { Link, useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import { textOrNull } from './event-meta';

type EventStatus = 'PLANNED' | 'DONE' | 'CANCELLED' | 'SCHEDULED' | 'PLAYED';
import { useMutation } from './use-mutation';

/**
 * Actions d'un événement : export iCalendar (tout membre), puis pour
 * l'encadrement modification, changement de statut et suppression.
 */
export function EventActions({
  url,
  editHref,
  afterDelete,
  canManage,
  statuses,
  current,
}: {
  url: string;
  editHref: string;
  afterDelete: string;
  canManage: boolean;
  statuses: readonly EventStatus[];
  current: EventStatus;
}) {
  const t = useTranslations('events');
  const tc = useTranslations('common');
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const { pending, error, run } = useMutation();
  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap justify-end gap-2">
        <Button asChild variant="secondary">
          <a href={`${url}/calendar.ics`} download>
            <CalendarPlus aria-hidden />
            {t('addToCalendar')}
          </a>
        </Button>
        {canManage ? (
          <>
            <Button asChild variant="secondary">
              <Link href={editHref}>
                <Pencil aria-hidden />
                {t('edit')}
              </Link>
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary" disabled={pending}>
                  {t('changeStatus')}
                  <ChevronDown aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {statuses
                  .filter((status) => status !== current)
                  .map((status) => (
                    <DropdownMenuItem
                      key={status}
                      onSelect={() =>
                        run(() => apiFetch(url, { method: 'PATCH', json: { status } }))
                      }
                    >
                      {t(`setStatus.${status}`)}
                    </DropdownMenuItem>
                  ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <Dialog open={confirm} onOpenChange={setConfirm}>
              <DialogTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={tc('delete')}>
                  <Trash2 aria-hidden />
                </Button>
              </DialogTrigger>
              <DialogContent
                title={t('deleteTitle')}
                description={t('deleteText')}
                closeLabel={tc('close')}
              >
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" onClick={() => setConfirm(false)}>
                    {tc('cancel')}
                  </Button>
                  <Button
                    variant="danger"
                    disabled={pending}
                    onClick={() =>
                      run(() => apiFetch(url, { method: 'DELETE' }), {
                        onDone: () => router.push(afterDelete),
                      })
                    }
                  >
                    {tc('delete')}
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
          </>
        ) : null}
      </div>
      {error ? (
        <Callout tone="danger" role="alert">
          {error}
        </Callout>
      ) : null}
    </div>
  );
}

/** Compte rendu après l'événement : saisi par l'encadrement, lu par l'équipe. */
export function ReportPanel({
  url,
  report,
  reportedAt,
  canManage,
}: {
  url: string;
  report: string | null;
  reportedAt: string | null;
  canManage: boolean;
}) {
  const t = useTranslations('events');
  const tc = useTranslations('common');
  const fieldId = useId();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(report ?? '');
  const { pending, error, run } = useMutation();
  return (
    <Panel aria-label={t('report')}>
      <PanelHeader
        title={t('report')}
        actions={
          canManage && !editing ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setDraft(report ?? '');
                setEditing(true);
              }}
            >
              <Pencil aria-hidden />
              {report ? t('edit') : t('writeReport')}
            </Button>
          ) : null
        }
      />
      <PanelBody className="space-y-3">
        {editing ? (
          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              run(() => apiFetch(url, { method: 'PATCH', json: { report: textOrNull(draft) } }), {
                onDone: () => setEditing(false),
              });
            }}
          >
            <label htmlFor={fieldId} className="sr-only">
              {t('report')}
            </label>
            <Textarea
              id={fieldId}
              className="min-h-40"
              maxLength={5000}
              value={draft}
              placeholder={t('reportPlaceholder')}
              onChange={(event) => setDraft(event.target.value)}
            />
            <div className="flex gap-2">
              <Button type="submit" variant="primary" size="sm" disabled={pending}>
                {tc('save')}
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)}>
                {tc('cancel')}
              </Button>
            </div>
          </form>
        ) : report ? (
          <>
            <p className="whitespace-pre-line text-sm leading-relaxed text-fg">{report}</p>
            {reportedAt ? (
              <p className="font-mono text-xs text-fg-3">
                {t('reportedAt', { date: new Date(reportedAt) })}
              </p>
            ) : null}
          </>
        ) : (
          <p className="text-sm text-fg-2">{t('reportEmpty')}</p>
        )}
        {error ? (
          <Callout tone="danger" role="alert">
            {error}
          </Callout>
        ) : null}
      </PanelBody>
    </Panel>
  );
}
