'use client';

import { Avatar, Button, Callout, Textarea } from '@pika-tactics/ui';
import { CornerDownRight, Pencil, Trash2 } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, useTransition, type FormEvent } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { Link } from '@/i18n/navigation';
import { ApiClientError, apiFetch } from '@/lib/api-client';
import type { CommentBlock, CommunityCommentView } from '@/lib/api-types';
import { ReportButton } from './report-dialog';

const MAX = 1000;

/** Commentaires en texte brut, réponses sur un niveau. */
export function CommentsSection({
  publicationId,
  token,
  initial,
  blocked,
  viewerId,
}: {
  publicationId: string;
  token?: string;
  initial: CommunityCommentView[];
  blocked: CommentBlock | null;
  viewerId: string | null;
}) {
  const t = useTranslations('community.comments');
  const [comments, setComments] = useState(initial);
  const query = token ? `?k=${encodeURIComponent(token)}` : '';
  const roots = comments.filter((comment) => comment.parentId === null);
  const replies = (id: string) => comments.filter((comment) => comment.parentId === id);
  const add = (comment: CommunityCommentView) => setComments((list) => [...list, comment]);
  const replace = (comment: CommunityCommentView) =>
    setComments((list) => list.map((item) => (item.id === comment.id ? comment : item)));
  const remove = (id: string) =>
    setComments((list) => list.filter((item) => item.id !== id && item.parentId !== id));

  return (
    <section aria-labelledby="comments-title" className="grid gap-4">
      <h2 id="comments-title" className="font-display text-2xl font-bold uppercase tracking-wide">
        {t('title', { count: comments.length })}
      </h2>
      {blocked === 'disabled' ? (
        <p className="text-sm text-fg-2">{t('disabled')}</p>
      ) : blocked === 'anonymous' ? (
        <p className="text-sm text-fg-2">
          <Link href="/login" className="text-accent hover:underline">
            {t('signIn')}
          </Link>{' '}
          {t('signInHint')}
        </p>
      ) : blocked === 'new-account' ? (
        <p className="text-sm text-fg-2">{t('newAccount')}</p>
      ) : (
        <CommentForm
          url={`/api/v1/community/publications/${publicationId}/comments${query}`}
          onDone={add}
        />
      )}
      {roots.length === 0 ? (
        <p className="text-sm text-fg-3">{t('empty')}</p>
      ) : (
        <ul className="grid gap-3">
          {roots.map((comment) => (
            <li key={comment.id} className="grid gap-2">
              <CommentItem
                comment={comment}
                token={token}
                viewerId={viewerId}
                onChange={replace}
                onRemove={remove}
                replyUrl={
                  blocked === null
                    ? `/api/v1/community/publications/${publicationId}/comments${query}`
                    : null
                }
                onReply={add}
              />
              {replies(comment.id).length > 0 ? (
                <ul className="ml-6 grid gap-2 border-l border-line pl-4">
                  {replies(comment.id).map((reply) => (
                    <li key={reply.id}>
                      <CommentItem
                        comment={reply}
                        token={token}
                        viewerId={viewerId}
                        onChange={replace}
                        onRemove={remove}
                        replyUrl={null}
                        onReply={add}
                      />
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function CommentForm({
  url,
  parentId,
  onDone,
  onCancel,
}: {
  url: string;
  parentId?: string;
  onDone: (comment: CommunityCommentView) => void;
  onCancel?: () => void;
}) {
  const t = useTranslations('community.comments');
  const tc = useTranslations('common');
  const toMessage = useErrorMessage();
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      try {
        const comment = await apiFetch<CommunityCommentView>(url, {
          method: 'POST',
          json: { body: body.trim(), ...(parentId ? { parentId } : {}) },
        });
        setBody('');
        onDone(comment);
        onCancel?.();
      } catch (caught) {
        if (caught instanceof ApiClientError && caught.status === 409) setError(t('duplicate'));
        else if (caught instanceof ApiClientError && caught.status === 400) setError(t('invalid'));
        else setError(toMessage(caught));
      }
    });
  }

  return (
    <form onSubmit={submit} className="grid gap-2">
      <label className="sr-only" htmlFor={parentId ? `reply-${parentId}` : 'new-comment'}>
        {parentId ? t('reply') : t('add')}
      </label>
      <Textarea
        id={parentId ? `reply-${parentId}` : 'new-comment'}
        rows={parentId ? 2 : 3}
        maxLength={MAX}
        value={body}
        placeholder={parentId ? t('replyPlaceholder') : t('placeholder')}
        onChange={(event) => setBody(event.target.value)}
      />
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-xs text-fg-3">
          {body.length}/{MAX} · {t('rules')}
        </span>
        <div className="flex gap-2">
          {onCancel ? (
            <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
              {tc('cancel')}
            </Button>
          ) : null}
          <Button
            type="submit"
            size="sm"
            variant="primary"
            loading={pending}
            disabled={body.trim().length === 0}
          >
            {parentId ? t('reply') : t('add')}
          </Button>
        </div>
      </div>
      {error ? (
        <Callout tone="danger" role="alert">
          {error}
        </Callout>
      ) : null}
    </form>
  );
}

function CommentItem({
  comment,
  token,
  viewerId,
  onChange,
  onRemove,
  replyUrl,
  onReply,
}: {
  comment: CommunityCommentView;
  token?: string;
  viewerId: string | null;
  onChange: (comment: CommunityCommentView) => void;
  onRemove: (id: string) => void;
  replyUrl: string | null;
  onReply: (comment: CommunityCommentView) => void;
}) {
  const t = useTranslations('community.comments');
  const tc = useTranslations('common');
  const format = useFormatter();
  const toMessage = useErrorMessage();
  const [mode, setMode] = useState<'view' | 'edit' | 'reply'>('view');
  const [body, setBody] = useState(comment.body ?? '');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function run(action: () => Promise<void>) {
    setError(null);
    startTransition(async () => {
      try {
        await action();
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  const hidden = comment.status === 'HIDDEN';
  return (
    <article className="rounded-md border border-line bg-bg-2 p-3">
      <header className="flex flex-wrap items-center gap-2 text-xs text-fg-3">
        <Avatar
          src={comment.author?.avatarUrl ?? null}
          name={comment.author?.name ?? '?'}
          size={20}
        />
        {comment.author ? (
          <Link
            href={`/community/authors/${comment.author.id}`}
            className="font-medium text-fg hover:underline"
          >
            {comment.author.name}
          </Link>
        ) : (
          <span>{t('deletedAccount')}</span>
        )}
        <time dateTime={comment.createdAt}>
          {format.dateTime(new Date(comment.createdAt), {
            dateStyle: 'medium',
            timeStyle: 'short',
          })}
        </time>
        {comment.editedAt ? <span>· {t('edited')}</span> : null}
      </header>
      {mode === 'edit' ? (
        <form
          className="mt-2 grid gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            run(async () => {
              onChange(
                await apiFetch<CommunityCommentView>(`/api/v1/community/comments/${comment.id}`, {
                  method: 'PATCH',
                  json: { body: body.trim() },
                }),
              );
              setMode('view');
            });
          }}
        >
          <Textarea
            rows={3}
            maxLength={MAX}
            value={body}
            aria-label={t('edit')}
            onChange={(event) => setBody(event.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setMode('view')}>
              {tc('cancel')}
            </Button>
            <Button
              type="submit"
              size="sm"
              variant="primary"
              loading={pending}
              disabled={!body.trim()}
            >
              {tc('save')}
            </Button>
          </div>
        </form>
      ) : hidden && comment.body === null ? (
        <p className="mt-2 text-sm italic text-fg-3">{t('hidden')}</p>
      ) : (
        <>
          <p className="mt-2 whitespace-pre-line break-words text-sm text-fg">{comment.body}</p>
          {hidden ? (
            <p className="mt-1 text-xs text-red-300">
              {t('hiddenOwn')}
              {comment.hiddenReason ? ` « ${comment.hiddenReason} »` : ''}
            </p>
          ) : null}
        </>
      )}
      {mode !== 'edit' ? (
        <div className="mt-2 flex flex-wrap gap-1">
          {replyUrl && !hidden ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setMode(mode === 'reply' ? 'view' : 'reply')}
            >
              <CornerDownRight aria-hidden />
              {t('reply')}
            </Button>
          ) : null}
          {comment.permissions.edit ? (
            <Button size="sm" variant="ghost" onClick={() => setMode('edit')}>
              <Pencil aria-hidden />
              {t('edit')}
            </Button>
          ) : null}
          {comment.permissions.delete ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() =>
                run(async () => {
                  await apiFetch(`/api/v1/community/comments/${comment.id}`, { method: 'DELETE' });
                  onRemove(comment.id);
                })
              }
            >
              <Trash2 aria-hidden />
              {tc('delete')}
            </Button>
          ) : null}
          {viewerId && comment.author && comment.author.id !== viewerId && !hidden ? (
            <ReportButton target={{ type: 'COMMENT', id: comment.id }} token={token} />
          ) : null}
        </div>
      ) : null}
      {mode === 'reply' && replyUrl ? (
        <div className="mt-2">
          <CommentForm
            url={replyUrl}
            parentId={comment.id}
            onDone={onReply}
            onCancel={() => setMode('view')}
          />
        </div>
      ) : null}
      {error ? (
        <Callout tone="danger" role="alert" className="mt-2">
          {error}
        </Callout>
      ) : null}
    </article>
  );
}
