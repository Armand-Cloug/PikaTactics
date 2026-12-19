'use client';

import { Avatar, Button, Callout, Panel, PanelBody, PanelHeader, Textarea } from '@pika-tactics/ui';
import { Pencil, Trash2 } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { apiFetch } from '@/lib/api-client';
import type { EventCommentView } from '@/lib/api-types';
import { useMutation } from './use-mutation';

/** Discussion de l'événement : membres de l'équipe ; modification par l'auteur. */
export function CommentsPanel({ url, comments }: { url: string; comments: EventCommentView[] }) {
  const t = useTranslations('events');
  const tc = useTranslations('common');
  const format = useFormatter();
  const bodyId = useId();
  const [body, setBody] = useState('');
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const { pending, error, run } = useMutation();

  return (
    <Panel aria-label={t('comments')}>
      <PanelHeader title={t('comments')} />
      <PanelBody className="space-y-4" aria-busy={pending}>
        {comments.length === 0 ? (
          <p className="text-sm text-fg-2">{t('commentsEmpty')}</p>
        ) : (
          <ul className="space-y-3">
            {comments.map((comment) => (
              <li key={comment.id} className="flex gap-3">
                <Avatar src={comment.author.avatarUrl} name={comment.author.name} size={28} />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-baseline gap-x-2 text-xs text-fg-3">
                    <span className="font-medium text-fg-2">{comment.author.name}</span>
                    <time dateTime={comment.createdAt}>
                      {format.dateTime(new Date(comment.createdAt), {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </time>
                    {comment.edited ? <span>{t('edited')}</span> : null}
                  </p>
                  {editing?.id === comment.id ? (
                    <form
                      className="mt-1 space-y-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        run(
                          () =>
                            apiFetch(`${url}/comments/${comment.id}`, {
                              method: 'PATCH',
                              json: { body: editing.body.trim() },
                            }),
                          { onDone: () => setEditing(null) },
                        );
                      }}
                    >
                      <Textarea
                        aria-label={t('editComment')}
                        value={editing.body}
                        maxLength={1000}
                        onChange={(event) =>
                          setEditing({ id: comment.id, body: event.target.value })
                        }
                      />
                      <div className="flex gap-2">
                        <Button type="submit" size="sm" variant="primary" disabled={pending}>
                          {tc('save')}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setEditing(null)}
                        >
                          {tc('cancel')}
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <p className="mt-0.5 whitespace-pre-line break-words text-sm text-fg">
                      {comment.body}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-start gap-1">
                  {comment.canEdit && editing?.id !== comment.id ? (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t('editComment')}
                      onClick={() => setEditing({ id: comment.id, body: comment.body })}
                    >
                      <Pencil aria-hidden />
                    </Button>
                  ) : null}
                  {comment.canDelete ? (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t('deleteComment')}
                      disabled={pending}
                      onClick={() =>
                        run(() => apiFetch(`${url}/comments/${comment.id}`, { method: 'DELETE' }))
                      }
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!body.trim()) return;
            run(
              () => apiFetch(`${url}/comments`, { method: 'POST', json: { body: body.trim() } }),
              { onDone: () => setBody('') },
            );
          }}
        >
          <label htmlFor={bodyId} className="text-sm font-medium text-fg">
            {t('newComment')}
          </label>
          <Textarea
            id={bodyId}
            value={body}
            maxLength={1000}
            onChange={(event) => setBody(event.target.value)}
          />
          <Button type="submit" variant="secondary" disabled={pending || !body.trim()}>
            {t('postComment')}
          </Button>
        </form>
        {error ? (
          <Callout tone="danger" role="alert">
            {error}
          </Callout>
        ) : null}
      </PanelBody>
    </Panel>
  );
}
