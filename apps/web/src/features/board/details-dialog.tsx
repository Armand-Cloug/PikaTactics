'use client';

import { strategyTagsSchema } from '@pika-tactics/validation';
import {
  Button,
  Callout,
  Dialog,
  DialogContent,
  Field,
  Input,
  NativeSelect,
  Textarea,
} from '@pika-tactics/ui';
import { Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, useTransition, type FormEvent } from 'react';
import { ProvenanceNote } from '@/features/community/provenance-note';
import { LinkedBudgets } from '@/features/economy/linked-budgets';
import type { StrategyMeta } from './store';

export interface DetailsInput {
  title: string;
  side: 'T' | 'CT';
  description: string | null;
  tags: string[];
}

export function DetailsDialog({
  open,
  onOpenChange,
  meta,
  readOnly,
  canDelete,
  onSubmit,
  onDelete,
  budgets,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  meta: StrategyMeta;
  readOnly: boolean;
  canDelete: boolean;
  onSubmit: (input: DetailsInput) => Promise<string | null>;
  onDelete: () => Promise<string | null>;
  /** Scénarios d'achat liés (Economy Manager). */
  budgets?: {
    strategyId: string;
    scope: { type: 'team'; slug: string } | { type: 'personal' };
  };
}) {
  const t = useTranslations();
  const [title, setTitle] = useState(meta.title);
  const [side, setSide] = useState(meta.side);
  const [description, setDescription] = useState(meta.description ?? '');
  const [tags, setTags] = useState(meta.tags.join(', '));
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsedTags = strategyTagsSchema.safeParse(
      tags
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
    );
    if (title.trim().length < 2 || !parsedTags.success) {
      setError(t('errors.VALIDATION_FAILED'));
      return;
    }
    startTransition(async () => {
      const message = await onSubmit({
        title: title.trim(),
        side,
        description: description.trim() || null,
        tags: parsedTags.data,
      });
      setError(message);
      if (!message) onOpenChange(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={t('board.detailsTitle')}
        description={t('board.detailsDescription')}
        closeLabel={t('common.close')}
      >
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <Field label={t('strategies.title')}>
            {(props) => (
              <Input
                {...props}
                value={title}
                maxLength={80}
                disabled={readOnly}
                required
                onChange={(event) => setTitle(event.target.value)}
              />
            )}
          </Field>
          <Field label={t('strategies.sideLabel')}>
            {(props) => (
              <NativeSelect
                {...props}
                value={side}
                disabled={readOnly}
                onChange={(event) => setSide(event.target.value as 'T' | 'CT')}
              >
                <option value="T">{t('strategies.sideLong.T')}</option>
                <option value="CT">{t('strategies.sideLong.CT')}</option>
              </NativeSelect>
            )}
          </Field>
          <Field label={t('strategies.description')}>
            {(props) => (
              <Textarea
                {...props}
                value={description}
                maxLength={1000}
                disabled={readOnly}
                onChange={(event) => setDescription(event.target.value)}
              />
            )}
          </Field>
          <Field label={t('strategies.tags')} hint={t('strategies.tagsHint')}>
            {(props) => (
              <Input
                {...props}
                value={tags}
                maxLength={220}
                disabled={readOnly}
                onChange={(event) => setTags(event.target.value)}
              />
            )}
          </Field>
          {open && budgets ? <LinkedBudgets {...budgets} /> : null}
          {open && budgets ? (
            <ProvenanceNote kind="STRATEGY" targetId={budgets.strategyId} />
          ) : null}
          {error ? (
            <Callout tone="danger" role="alert">
              {error}
            </Callout>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {canDelete ? (
              confirmDelete ? (
                <Button
                  type="button"
                  variant="danger"
                  loading={pending}
                  onClick={() =>
                    startTransition(async () => {
                      const message = await onDelete();
                      if (message) setError(message);
                    })
                  }
                >
                  <Trash2 aria-hidden />
                  {t('common.confirm')}
                </Button>
              ) : (
                <Button type="button" variant="ghost" onClick={() => setConfirmDelete(true)}>
                  <Trash2 aria-hidden />
                  {t('board.deleteStrategy')}
                </Button>
              )
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                {t('common.cancel')}
              </Button>
              {readOnly ? null : (
                <Button type="submit" variant="primary" loading={pending}>
                  {t('common.save')}
                </Button>
              )}
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
