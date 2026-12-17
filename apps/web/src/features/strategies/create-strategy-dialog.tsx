'use client';

import { createDefaultDocument } from '@pika-tactics/tactical-engine';
import { createStrategySchema } from '@pika-tactics/validation';
import {
  Button,
  Callout,
  Dialog,
  DialogContent,
  DialogTrigger,
  Field,
  Input,
  NativeSelect,
} from '@pika-tactics/ui';
import { Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, useTransition, type FormEvent, type ReactNode } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type { Localized, MapSummary, StrategySummary } from '@/lib/api-types';

export interface SpaceOption {
  key: string;
  label: string;
  teamSlug: string | null;
}

export function CreateStrategyDialog({
  maps,
  spaces,
  defaultMap,
  defaultSpace,
  trigger,
}: {
  maps: MapSummary[];
  spaces: SpaceOption[];
  defaultMap?: string;
  defaultSpace?: string;
  trigger?: ReactNode;
}) {
  const t = useTranslations();
  const locale = useLocale() as keyof Localized;
  const toMessage = useErrorMessage();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [mapSlug, setMapSlug] = useState(defaultMap ?? maps[0]?.slug ?? '');
  const [side, setSide] = useState<'T' | 'CT'>('T');
  const [space, setSpace] = useState(defaultSpace ?? spaces[0]?.key ?? 'personal');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    const document = createDefaultDocument({
      players: t('board.defaultLayers.players'),
      utility: t('board.defaultLayers.utility'),
      notes: t('board.defaultLayers.notes'),
    });
    const parsed = createStrategySchema.safeParse({ title, mapSlug, side, document });
    if (!parsed.success) {
      setError(t('errors.VALIDATION_FAILED'));
      return;
    }
    const target = spaces.find((option) => option.key === space);
    const url = target?.teamSlug
      ? `/api/v1/teams/${encodeURIComponent(target.teamSlug)}/strategies`
      : '/api/v1/users/me/strategies';
    setError(null);
    startTransition(async () => {
      try {
        const created = await apiFetch<StrategySummary>(url, { method: 'POST', json: parsed.data });
        setOpen(false);
        router.push(`/board/${created.id}`);
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="primary" disabled={maps.length === 0}>
            <Plus aria-hidden />
            {t('strategies.new')}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent
        title={t('strategies.createTitle')}
        description={t('strategies.createDescription')}
        closeLabel={t('common.close')}
      >
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <Field label={t('strategies.title')}>
            {(props) => (
              <Input
                {...props}
                value={title}
                maxLength={80}
                autoComplete="off"
                required
                onChange={(event) => setTitle(event.target.value)}
              />
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('strategies.map')}>
              {(props) => (
                <NativeSelect
                  {...props}
                  value={mapSlug}
                  onChange={(event) => setMapSlug(event.target.value)}
                >
                  {maps.map((map) => (
                    <option key={map.slug} value={map.slug}>
                      {map.name[locale]}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
            <Field label={t('strategies.sideLabel')}>
              {(props) => (
                <NativeSelect
                  {...props}
                  value={side}
                  onChange={(event) => setSide(event.target.value as 'T' | 'CT')}
                >
                  <option value="T">{t('strategies.sideLong.T')}</option>
                  <option value="CT">{t('strategies.sideLong.CT')}</option>
                </NativeSelect>
              )}
            </Field>
          </div>
          <Field label={t('strategies.space')} hint={t('strategies.spaceHint')}>
            {(props) => (
              <NativeSelect
                {...props}
                value={space}
                onChange={(event) => setSpace(event.target.value)}
              >
                {spaces.map((option) => (
                  <option key={option.key} value={option.key}>
                    {option.label}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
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
              {t('strategies.create')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
