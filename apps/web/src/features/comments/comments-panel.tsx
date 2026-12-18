'use client';

import { getTrack, type BoardDocument, type BoardElement } from '@pika-tactics/tactical-engine';
import { Button, Callout, Textarea, cn } from '@pika-tactics/ui';
import { Check, CornerDownRight, MapPin, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { apiFetch } from '@/lib/api-client';
import type { StrategyComment, StrategyComments } from '@/lib/api-types';
import { PanelSection } from '../board/panels';
import { selectDocument, useBoard, useBoardApi, useTrack } from '../board/store';
import { useSession } from '../collab/session-context';

const MAX_BODY = 1000;

function elementLabel(element: BoardElement): string {
  return 'label' in element && typeof element.label === 'string' ? element.label : '';
}

/** Phase d'un commentaire : ligne principale ou variante, et son index. */
function locatePhase(document: BoardDocument, phaseId: string) {
  const main = document.phases.findIndex((phase) => phase.id === phaseId);
  if (main >= 0) return { branchId: null, index: main, name: document.phases[main]?.name ?? '' };
  for (const branch of document.branches) {
    const track = getTrack(document, branch.id);
    const index = track.phases.findIndex((phase) => phase.id === phaseId);
    if (index >= 0) {
      return { branchId: branch.id, index, name: track.phases[index]?.name ?? '' };
    }
  }
  return null;
}

/**
 * Commentaires de la stratégie (v0.4) : rattachés à une phase et, le cas
 * échéant, à un élément. Stockés par l'API ; les autres participants sont
 * prévenus par la session collaborative et rechargent la liste.
 */
export function CommentsPanel({ strategyId }: { strategyId: string }) {
  const t = useTranslations('board.comments');
  const toMessage = useErrorMessage();
  const sessionRef = useSession();
  const version = useBoard((state) => state.commentsVersion);
  const [data, setData] = useState<StrategyComments | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scope, setScope] = useState<'phase' | 'all'>('phase');
  const [showResolved, setShowResolved] = useState(false);
  const base = `/api/v1/strategies/${strategyId}/comments`;
  const track = useTrack();
  const phaseIndex = useBoard((state) => state.phaseIndex);
  const currentPhase = track.phases[phaseIndex];

  const load = useCallback(async () => {
    try {
      setData(await apiFetch<StrategyComments>(base));
      setError(null);
    } catch (caught) {
      setError(toMessage(caught));
    }
  }, [base, toMessage]);

  useEffect(() => {
    let stopped = false;
    apiFetch<StrategyComments>(base)
      .then((result) => {
        if (!stopped) setData(result);
      })
      .catch((caught: unknown) => {
        if (!stopped) setError(toMessage(caught));
      });
    return () => {
      stopped = true;
    };
  }, [base, toMessage, version]);

  /** Après une modification : liste rechargée et autres participants prévenus. */
  const changed = useCallback(async () => {
    sessionRef.current?.notify('comments');
    await load();
  }, [load, sessionRef]);

  const comments = data?.comments ?? [];
  const replies = new Map<string, StrategyComment[]>();
  for (const comment of comments) {
    if (!comment.parentId) continue;
    replies.set(comment.parentId, [...(replies.get(comment.parentId) ?? []), comment]);
  }
  const threads = comments.filter(
    (comment) =>
      !comment.parentId &&
      (showResolved || !comment.resolved) &&
      (scope === 'all' || comment.phaseId === null || comment.phaseId === currentPhase?.id),
  );
  const open = comments.filter((comment) => !comment.parentId && !comment.resolved).length;

  return (
    <PanelSection title={t('title', { count: open })}>
      <div className="mb-2 flex flex-wrap items-center gap-1" role="group" aria-label={t('filter')}>
        {(['phase', 'all'] as const).map((value) => (
          <Button
            key={value}
            size="sm"
            variant={scope === value ? 'secondary' : 'ghost'}
            aria-pressed={scope === value}
            className="h-7 px-2 text-xs"
            onClick={() => setScope(value)}
          >
            {t(`scope.${value}`)}
          </Button>
        ))}
        <label className="ml-auto flex items-center gap-1.5 text-xs text-fg-2">
          <input
            type="checkbox"
            checked={showResolved}
            onChange={(event) => setShowResolved(event.target.checked)}
            className="accent-[var(--color-accent)]"
          />
          {t('showResolved')}
        </label>
      </div>
      {error ? (
        <Callout tone="danger" role="alert" className="mb-2">
          {error}
        </Callout>
      ) : null}
      {data === null && !error ? <p className="text-xs text-fg-3">{t('loading')}</p> : null}
      {data && threads.length === 0 ? <p className="text-xs text-fg-3">{t('empty')}</p> : null}
      <ul className="space-y-2">
        {threads.map((comment) => (
          <CommentThread
            key={comment.id}
            comment={comment}
            replies={replies.get(comment.id) ?? []}
            base={base}
            onChanged={changed}
            onError={setError}
          />
        ))}
      </ul>
      {data?.permissions.create ? (
        <Composer base={base} phaseId={currentPhase?.id ?? null} onChanged={changed} />
      ) : null}
    </PanelSection>
  );
}

function Composer({
  base,
  phaseId,
  parentId,
  onChanged,
  onCancel,
}: {
  base: string;
  phaseId: string | null;
  parentId?: string;
  onChanged: () => Promise<void>;
  onCancel?: () => void;
}) {
  const t = useTranslations('board.comments');
  const toMessage = useErrorMessage();
  const id = useId();
  const document = useBoard(selectDocument);
  const selection = useBoard((state) => state.selection);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const element =
    !parentId && selection.length === 1
      ? document.elements.find((candidate) => candidate.id === selection[0])
      : undefined;
  const phaseName = phaseId ? locatePhase(document, phaseId)?.name : undefined;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const value = body.trim();
    if (!value) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(base, {
        method: 'POST',
        json: parentId
          ? { body: value, parentId }
          : {
              body: value,
              ...(phaseId ? { phaseId } : {}),
              ...(element ? { elementId: element.id } : {}),
            },
      });
      setBody('');
      await onChanged();
      onCancel?.();
    } catch (caught) {
      setError(toMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="mt-3 space-y-2">
      <label htmlFor={id} className="sr-only">
        {parentId ? t('reply') : t('new')}
      </label>
      <Textarea
        id={id}
        value={body}
        maxLength={MAX_BODY}
        rows={parentId ? 2 : 3}
        placeholder={parentId ? t('replyPlaceholder') : t('placeholder')}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }}
        className="text-sm"
      />
      {!parentId && phaseName ? (
        <p className="flex items-center gap-1 text-[11px] text-fg-3">
          <MapPin className="size-3" aria-hidden />
          {element
            ? t('anchorElement', {
                phase: phaseName,
                element: elementLabel(element) || t('element'),
              })
            : t('anchorPhase', { phase: phaseName })}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        {onCancel ? (
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
            {t('cancel')}
          </Button>
        ) : null}
        <Button type="submit" size="sm" variant="secondary" loading={busy} disabled={!body.trim()}>
          {parentId ? t('sendReply') : t('send')}
        </Button>
      </div>
    </form>
  );
}

function CommentThread({
  comment,
  replies,
  base,
  onChanged,
  onError,
}: {
  comment: StrategyComment;
  replies: StrategyComment[];
  base: string;
  onChanged: () => Promise<void>;
  onError: (message: string | null) => void;
}) {
  const t = useTranslations('board.comments');
  const api = useBoardApi();
  const document = useBoard(selectDocument);
  const [replying, setReplying] = useState(false);
  const location = comment.phaseId ? locatePhase(document, comment.phaseId) : null;
  const element = comment.elementId
    ? document.elements.find((candidate) => candidate.id === comment.elementId)
    : undefined;

  function reveal() {
    if (!location) return;
    const state = api.getState();
    state.setBranch(location.branchId);
    state.setPhase(location.index);
    if (element) {
      const level = element.level ?? 'main';
      if (level !== state.level) state.setLevel(level);
      state.select([element.id]);
    }
  }

  return (
    <li className={cn('rounded-md border border-line bg-bg p-2', comment.resolved && 'opacity-70')}>
      <CommentBody comment={comment} base={base} onChanged={onChanged} onError={onError} />
      {location ? (
        <button
          type="button"
          onClick={reveal}
          className="mt-1 flex items-center gap-1 rounded-sm text-[11px] text-fg-2 hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
        >
          <MapPin className="size-3" aria-hidden />
          {element
            ? t('anchorElement', {
                phase: location.name,
                element: elementLabel(element) || t('element'),
              })
            : t('anchorPhase', { phase: location.name })}
        </button>
      ) : comment.phaseId ? (
        <p className="mt-1 text-[11px] text-fg-3">{t('anchorGone')}</p>
      ) : null}
      {replies.length > 0 ? (
        <ul className="mt-2 space-y-2 border-l border-line pl-2">
          {replies.map((reply) => (
            <li key={reply.id}>
              <CommentBody comment={reply} base={base} onChanged={onChanged} onError={onError} />
            </li>
          ))}
        </ul>
      ) : null}
      {replying ? (
        <Composer
          base={base}
          phaseId={null}
          parentId={comment.id}
          onChanged={onChanged}
          onCancel={() => setReplying(false)}
        />
      ) : (
        <Button
          size="sm"
          variant="ghost"
          className="mt-1 h-7 px-2 text-xs"
          onClick={() => setReplying(true)}
        >
          <CornerDownRight aria-hidden />
          {t('reply')}
        </Button>
      )}
    </li>
  );
}

function CommentBody({
  comment,
  base,
  onChanged,
  onError,
}: {
  comment: StrategyComment;
  base: string;
  onChanged: () => Promise<void>;
  onError: (message: string | null) => void;
}) {
  const t = useTranslations('board.comments');
  const format = useFormatter();
  const toMessage = useErrorMessage();
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(comment.body);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const url = `${base}/${comment.id}`;

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    onError(null);
    try {
      await action();
      await onChanged();
      return true;
    } catch (caught) {
      onError(toMessage(caught));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <article aria-label={t('by', { name: comment.author?.name ?? t('deletedUser') })}>
      <header className="flex items-baseline justify-between gap-2">
        <span className="truncate text-xs font-semibold text-fg">
          {comment.author?.name ?? t('deletedUser')}
        </span>
        <time dateTime={comment.createdAt} className="shrink-0 font-mono text-[10px] text-fg-3">
          {format.dateTime(new Date(comment.createdAt), { dateStyle: 'short', timeStyle: 'short' })}
        </time>
      </header>
      {editing ? (
        <form
          className="mt-1 space-y-1"
          onSubmit={(event) => {
            event.preventDefault();
            const value = draft.trim();
            if (!value) return;
            void run(() => apiFetch(url, { method: 'PATCH', json: { body: value } })).then(
              (done) => done && setEditing(false),
            );
          }}
        >
          <label htmlFor={id} className="sr-only">
            {t('edit')}
          </label>
          <Textarea
            id={id}
            value={draft}
            maxLength={MAX_BODY}
            rows={2}
            onChange={(event) => setDraft(event.target.value)}
            className="text-sm"
          />
          <div className="flex justify-end gap-1">
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
              {t('cancel')}
            </Button>
            <Button type="submit" size="sm" variant="secondary" loading={busy}>
              {t('saveEdit')}
            </Button>
          </div>
        </form>
      ) : (
        <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-fg">{comment.body}</p>
      )}
      {comment.resolved ? (
        <p className="mt-1 text-[11px] text-success">
          {t('resolvedBy', { name: comment.resolvedBy?.name ?? t('deletedUser') })}
        </p>
      ) : null}
      {!editing ? (
        <div className="mt-1 flex flex-wrap gap-0.5">
          {comment.permissions.resolve ? (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs"
              disabled={busy}
              onClick={() =>
                void run(() =>
                  apiFetch(url, { method: 'PATCH', json: { resolved: !comment.resolved } }),
                )
              }
            >
              {comment.resolved ? <RotateCcw aria-hidden /> : <Check aria-hidden />}
              {comment.resolved ? t('reopen') : t('resolve')}
            </Button>
          ) : null}
          {comment.permissions.edit ? (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs"
              onClick={() => {
                setDraft(comment.body);
                setEditing(true);
              }}
            >
              <Pencil aria-hidden />
              {t('edit')}
            </Button>
          ) : null}
          {comment.permissions.delete && !confirming ? (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs"
              disabled={busy}
              onClick={() => setConfirming(true)}
            >
              <Trash2 aria-hidden />
              {t('delete')}
            </Button>
          ) : null}
          {confirming ? (
            <span role="group" aria-label={t('confirmDelete')} className="flex items-center gap-1">
              <span className="text-xs text-fg-2">{t('confirmDelete')}</span>
              <Button
                size="sm"
                variant="danger"
                className="h-7 px-2 text-xs"
                loading={busy}
                onClick={() =>
                  void run(() => apiFetch(url, { method: 'DELETE' })).then(() =>
                    setConfirming(false),
                  )
                }
              >
                {t('delete')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-xs"
                onClick={() => setConfirming(false)}
              >
                {t('cancel')}
              </Button>
            </span>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
