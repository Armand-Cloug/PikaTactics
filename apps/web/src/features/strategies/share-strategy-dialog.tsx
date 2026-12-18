'use client';

import {
  Button,
  Callout,
  Dialog,
  DialogContent,
  Field,
  Input,
  NativeSelect,
} from '@pika-tactics/ui';
import { useTranslations } from 'next-intl';
import { useState, useTransition, type FormEvent } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type { StrategySummary } from '@/lib/api-types';

/**
 * Partager une stratégie personnelle avec une équipe : copie en brouillon
 * dans l'espace de l'équipe (droit de modification requis, vérifié par l'API).
 */
export function ShareStrategyDialog({
  strategy,
  teams,
  onClose,
}: {
  strategy: StrategySummary;
  teams: { slug: string; name: string }[];
  onClose: () => void;
}) {
  const t = useTranslations('playbook.share');
  const tc = useTranslations('common');
  const router = useRouter();
  const toMessage = useErrorMessage();
  const [slug, setSlug] = useState(teams[0]?.slug ?? '');
  const [title, setTitle] = useState(strategy.title);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      try {
        const copy = await apiFetch<StrategySummary>(
          `/api/v1/strategies/${strategy.id}/duplicate`,
          { method: 'POST', json: { title, target: { kind: 'team', slug } } },
        );
        onClose();
        router.push(`/board/${copy.id}`);
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent title={t('title')} description={t('description')} closeLabel={tc('close')}>
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <Field label={t('team')}>
            {(props) => (
              <NativeSelect
                {...props}
                value={slug}
                onChange={(event) => setSlug(event.target.value)}
              >
                {teams.map((team) => (
                  <option key={team.slug} value={team.slug}>
                    {team.name}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
          <Field label={t('titleLabel')}>
            {(props) => (
              <Input
                {...props}
                value={title}
                maxLength={80}
                onChange={(event) => setTitle(event.target.value)}
              />
            )}
          </Field>
          {error ? (
            <Callout tone="danger" role="alert">
              {error}
            </Callout>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {tc('cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={pending}
              disabled={!slug || title.trim().length < 2}
            >
              {t('submit')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
