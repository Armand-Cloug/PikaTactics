'use client';

import { createGameMapSchema } from '@pika-tactics/validation';
import {
  Button,
  Callout,
  Dialog,
  DialogContent,
  DialogTrigger,
  Field,
  Input,
} from '@pika-tactics/ui';
import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, useTransition, type FormEvent } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type { AdminMap } from '@/lib/api-types';

export function DeclareMapDialog() {
  const t = useTranslations();
  const toMessage = useErrorMessage();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [slug, setSlug] = useState('');
  const [name, setName] = useState('');
  const [sourcePath, setSourcePath] = useState('');
  const [gameBuild, setGameBuild] = useState('');
  const [extractedAt, setExtractedAt] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = createGameMapSchema.safeParse({
      slug: slug.trim(),
      name,
      ...(sourcePath.trim() ? { sourcePath } : {}),
      ...(gameBuild.trim() ? { gameBuild } : {}),
      ...(extractedAt ? { extractedAt } : {}),
    });
    if (!parsed.success) {
      setError(t('errors.VALIDATION_FAILED'));
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        const map = await apiFetch<AdminMap>('/api/v1/admin/maps', {
          method: 'POST',
          json: parsed.data,
        });
        setOpen(false);
        router.push(`/admin/maps/${map.slug}`);
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="primary">
          <Plus aria-hidden />
          {t('adminMaps.declare')}
        </Button>
      </DialogTrigger>
      <DialogContent
        title={t('adminMaps.declareTitle')}
        description={t('adminMaps.declareDescription')}
        closeLabel={t('common.close')}
      >
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <Field label={t('adminMaps.slug')} hint={t('adminMaps.slugHint')}>
            {(props) => (
              <Input
                {...props}
                value={slug}
                maxLength={48}
                className="font-mono text-sm"
                autoComplete="off"
                required
                onChange={(event) => setSlug(event.target.value.toLowerCase())}
              />
            )}
          </Field>
          <Field label={t('adminMaps.name')}>
            {(props) => (
              <Input
                {...props}
                value={name}
                maxLength={48}
                required
                onChange={(event) => setName(event.target.value)}
              />
            )}
          </Field>
          <Field label={t('adminMaps.sourcePath')} hint={t('adminMaps.sourcePathHint')}>
            {(props) => (
              <Input
                {...props}
                value={sourcePath}
                maxLength={255}
                className="font-mono text-sm"
                onChange={(event) => setSourcePath(event.target.value)}
              />
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('adminMaps.gameBuild')}>
              {(props) => (
                <Input
                  {...props}
                  value={gameBuild}
                  maxLength={32}
                  className="font-mono text-sm"
                  onChange={(event) => setGameBuild(event.target.value)}
                />
              )}
            </Field>
            <Field label={t('adminMaps.extractedAt')}>
              {(props) => (
                <Input
                  {...props}
                  type="date"
                  value={extractedAt}
                  onChange={(event) => setExtractedAt(event.target.value)}
                />
              )}
            </Field>
          </div>
          {error ? (
            <Callout tone="danger" role="alert">
              {error}
            </Callout>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={pending}>
              {t('adminMaps.declare')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
