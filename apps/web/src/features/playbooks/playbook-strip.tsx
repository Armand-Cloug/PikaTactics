'use client';

import {
  Button,
  Callout,
  Dialog,
  DialogContent,
  DialogTrigger,
  Field,
  Input,
  Textarea,
} from '@pika-tactics/ui';
import { ListOrdered, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, useTransition, type FormEvent } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { Link, useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type { PlaybookSummary } from '@/lib/api-types';

/** Playbooks de l'espace affiché : sélections ordonnées (entraînement, match). */
export function PlaybookStrip({
  playbooks,
  createUrl,
  canCreate,
}: {
  playbooks: PlaybookSummary[];
  /** Route de création de l'espace (personnel ou équipe). */
  createUrl: string;
  canCreate: boolean;
}) {
  const t = useTranslations('playbooks');
  if (playbooks.length === 0 && !canCreate) return null;
  return (
    <section aria-labelledby="playbooks-title" className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 id="playbooks-title" className="eyebrow">
          {t('title')}
        </h2>
        {canCreate ? <CreatePlaybookDialog createUrl={createUrl} /> : null}
      </div>
      {playbooks.length === 0 ? (
        <p className="text-sm text-fg-2">{t('empty')}</p>
      ) : (
        <ul className="flex gap-2 overflow-x-auto pb-1">
          {playbooks.map((playbook) => (
            <li key={playbook.id} className="shrink-0">
              <Link
                href={`/playbook/${playbook.id}`}
                className="flex w-56 flex-col gap-1 rounded-md border border-line bg-bg-2 px-3 py-2 transition-colors hover:border-line-strong focus-visible:outline-2 focus-visible:outline-accent"
              >
                <span className="flex items-center gap-2 truncate font-medium text-fg">
                  <ListOrdered className="size-4 shrink-0 text-accent" aria-hidden />
                  <span className="truncate">{playbook.name}</span>
                </span>
                <span className="font-mono text-xs text-fg-2">
                  {t('count', { count: playbook.itemCount })}
                  {playbook.lineupCount > 0
                    ? ` · ${t('lineupCount', { count: playbook.lineupCount })}`
                    : ''}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function CreatePlaybookDialog({ createUrl }: { createUrl: string }) {
  const t = useTranslations('playbooks');
  const tc = useTranslations('common');
  const router = useRouter();
  const toMessage = useErrorMessage();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    setError(null);
    startTransition(async () => {
      try {
        const created = await apiFetch<PlaybookSummary>(createUrl, {
          method: 'POST',
          json: { name, ...(description.trim() ? { description } : {}) },
        });
        setOpen(false);
        router.push(`/playbook/${created.id}`);
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost">
          <Plus aria-hidden />
          {t('create')}
        </Button>
      </DialogTrigger>
      <DialogContent
        title={t('createTitle')}
        description={t('createDescription')}
        closeLabel={tc('close')}
      >
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <Field label={t('name')}>
            {(props) => (
              <Input
                {...props}
                value={name}
                maxLength={60}
                onChange={(event) => setName(event.target.value)}
              />
            )}
          </Field>
          <Field label={t('description')}>
            {(props) => (
              <Textarea
                {...props}
                value={description}
                maxLength={500}
                rows={3}
                onChange={(event) => setDescription(event.target.value)}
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
            <Button type="submit" variant="primary" loading={pending} disabled={!name.trim()}>
              {t('createSubmit')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
