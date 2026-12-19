'use client';

import { Button, Callout, Input, Panel, PanelBody, PanelHeader } from '@pika-tactics/ui';
import { Plus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { apiFetch } from '@/lib/api-client';
import type { ChecklistItemView } from '@/lib/api-types';
import { useMutation } from './use-mutation';

/** Checklist de préparation : cocher (tout membre), ajouter ou retirer (encadrement). */
export function ChecklistPanel({
  url,
  items,
  canManage,
}: {
  url: string;
  items: ChecklistItemView[];
  canManage: boolean;
}) {
  const t = useTranslations('events');
  const inputId = useId();
  const [label, setLabel] = useState('');
  const { pending, error, run } = useMutation();
  const done = items.filter((item) => item.done).length;

  return (
    <Panel aria-label={t('checklist')}>
      <PanelHeader
        title={t('checklist')}
        actions={
          items.length > 0 ? (
            <span className="font-mono text-xs text-fg-2">
              {t('checklistCount', { done, total: items.length })}
            </span>
          ) : null
        }
      />
      <PanelBody className="space-y-3" aria-busy={pending}>
        {items.length === 0 ? (
          <p className="text-sm text-fg-2">{t('checklistEmpty')}</p>
        ) : (
          <ul className="space-y-1">
            {items.map((item) => (
              <li key={item.id} className="flex items-start gap-2 rounded-md px-1 py-1">
                <input
                  id={`check-${item.id}`}
                  type="checkbox"
                  checked={item.done}
                  disabled={pending}
                  onChange={(event) =>
                    run(() =>
                      apiFetch(`${url}/checklist/${item.id}`, {
                        method: 'PATCH',
                        json: { done: event.target.checked },
                      }),
                    )
                  }
                  className="mt-0.5 size-4 shrink-0 accent-[var(--color-accent)]"
                />
                <label htmlFor={`check-${item.id}`} className="min-w-0 flex-1 text-sm">
                  <span className={item.done ? 'text-fg-3 line-through' : 'text-fg'}>
                    {item.label}
                  </span>
                  {item.done && item.doneBy ? (
                    <span className="block text-xs text-fg-3">
                      {t('checkedBy', { name: item.doneBy.name })}
                    </span>
                  ) : null}
                </label>
                {canManage ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t('removeItem', { label: item.label })}
                    disabled={pending}
                    onClick={() =>
                      run(() => apiFetch(`${url}/checklist/${item.id}`, { method: 'DELETE' }))
                    }
                  >
                    <Trash2 aria-hidden />
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {canManage ? (
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (!label.trim()) return;
              run(
                () =>
                  apiFetch(`${url}/checklist`, { method: 'POST', json: { label: label.trim() } }),
                { onDone: () => setLabel('') },
              );
            }}
          >
            <label htmlFor={inputId} className="sr-only">
              {t('checklistAdd')}
            </label>
            <Input
              id={inputId}
              value={label}
              maxLength={160}
              placeholder={t('checklistPlaceholder')}
              onChange={(event) => setLabel(event.target.value)}
            />
            <Button type="submit" variant="secondary" disabled={pending || !label.trim()}>
              <Plus aria-hidden />
              <span className="sr-only sm:not-sr-only">{t('add')}</span>
            </Button>
          </form>
        ) : null}
        {error ? (
          <Callout tone="danger" role="alert">
            {error}
          </Callout>
        ) : null}
      </PanelBody>
    </Panel>
  );
}
