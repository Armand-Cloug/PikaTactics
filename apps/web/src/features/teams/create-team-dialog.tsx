'use client';

import { createTeamSchema } from '@pika-tactics/validation';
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
import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, useTransition, type FormEvent } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type { TeamSummary } from '@/lib/api-types';

function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function CreateTeamDialog({ defaultOpen }: { defaultOpen?: boolean }) {
  const t = useTranslations();
  const toMessage = useErrorMessage();
  const router = useRouter();
  const [open, setOpen] = useState(Boolean(defaultOpen));
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [tag, setTag] = useState('');
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = createTeamSchema.safeParse({
      name,
      slug,
      ...(tag ? { tag } : {}),
      ...(description ? { description } : {}),
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues)
        next[String(issue.path[0])] = t('errors.VALIDATION_FAILED');
      setErrors(next);
      return;
    }
    setErrors({});
    setFormError(null);
    startTransition(async () => {
      try {
        const team = await apiFetch<TeamSummary>('/api/v1/teams', {
          method: 'POST',
          json: parsed.data,
        });
        setOpen(false);
        router.push(`/teams/${team.slug}`);
        router.refresh();
      } catch (error) {
        setFormError(toMessage(error));
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="primary">
          <Plus aria-hidden />
          {t('teams.create')}
        </Button>
      </DialogTrigger>
      <DialogContent
        title={t('teams.createTitle')}
        description={t('teams.createDescription')}
        closeLabel={t('common.close')}
      >
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <Field label={t('teams.name')} error={errors.name}>
            {(props) => (
              <Input
                {...props}
                value={name}
                maxLength={48}
                autoComplete="off"
                required
                onChange={(event) => {
                  setName(event.target.value);
                  if (!slugEdited) setSlug(slugify(event.target.value));
                }}
              />
            )}
          </Field>
          <Field label={t('teams.slug')} hint={t('teams.slugHint')} error={errors.slug}>
            {(props) => (
              <Input
                {...props}
                value={slug}
                maxLength={48}
                autoComplete="off"
                className="font-mono text-sm"
                onChange={(event) => {
                  setSlugEdited(true);
                  setSlug(event.target.value.toLowerCase());
                }}
              />
            )}
          </Field>
          <Field label={t('teams.tag')} hint={t('teams.tagHint')} error={errors.tag}>
            {(props) => (
              <Input
                {...props}
                value={tag}
                maxLength={6}
                autoComplete="off"
                onChange={(event) => setTag(event.target.value)}
              />
            )}
          </Field>
          <Field label={t('teams.description')} error={errors.description}>
            {(props) => (
              <Textarea
                {...props}
                value={description}
                maxLength={500}
                onChange={(event) => setDescription(event.target.value)}
              />
            )}
          </Field>
          {formError ? (
            <Callout tone="danger" role="alert">
              {formError}
            </Callout>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="primary" loading={pending}>
              {t('teams.create')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
