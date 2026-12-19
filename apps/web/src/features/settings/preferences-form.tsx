'use client';

import { LOCALES, type Locale } from '@pika-tactics/types';
import { Button, Callout, Field, Label, NativeSelect, Switch } from '@pika-tactics/ui';
import { useTranslations } from 'next-intl';
import { useId, useState, useTransition } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { usePathname, useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type { CurrentUser } from '@/lib/api-types';

type Preferences = CurrentUser['preferences'];

/** `timeZones` : liste IANA calculée côté serveur (identique au rendu et à l'hydratation). */
export function PreferencesForm({
  initial,
  timeZones,
}: {
  initial: Preferences;
  timeZones: string[];
}) {
  const t = useTranslations();
  const toMessage = useErrorMessage();
  const router = useRouter();
  const pathname = usePathname();
  const motionId = useId();
  const shareId = useId();
  const [prefs, setPrefs] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function update(patch: Partial<Preferences>) {
    const previous = prefs;
    setPrefs({ ...prefs, ...patch });
    setError(null);
    startTransition(async () => {
      try {
        await apiFetch('/api/v1/users/me/preferences', { method: 'PATCH', json: patch });
        if (patch.locale) router.replace(pathname, { locale: patch.locale });
        else router.refresh();
      } catch (caught) {
        setPrefs(previous);
        setError(toMessage(caught));
      }
    });
  }

  return (
    <div className="grid gap-5" aria-busy={pending}>
      <Field label={t('settings.language')}>
        {(props) => (
          <NativeSelect
            {...props}
            value={prefs.locale}
            onChange={(event) => update({ locale: event.target.value as Locale })}
          >
            {LOCALES.map((locale) => (
              <option key={locale} value={locale}>
                {t(`locale.${locale}`)}
              </option>
            ))}
          </NativeSelect>
        )}
      </Field>
      <Field label={t('settings.timeZone')} hint={t('settings.timeZoneHint')}>
        {(props) => (
          <div className="flex flex-wrap gap-2">
            <NativeSelect
              {...props}
              className="min-w-0 flex-1"
              value={prefs.timeZone}
              onChange={(event) => update({ timeZone: event.target.value })}
            >
              {(timeZones.includes(prefs.timeZone)
                ? timeZones
                : [prefs.timeZone, ...timeZones]
              ).map((zone) => (
                <option key={zone} value={zone}>
                  {zone.replaceAll('_', ' ')}
                </option>
              ))}
            </NativeSelect>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
                if (detected && timeZones.includes(detected)) update({ timeZone: detected });
              }}
            >
              {t('settings.timeZoneDetect')}
            </Button>
          </div>
        )}
      </Field>
      <Field label={t('settings.visibility')} hint={t('settings.visibilityHint')}>
        {(props) => (
          <NativeSelect
            {...props}
            value={prefs.profileVisibility}
            onChange={(event) =>
              update({ profileVisibility: event.target.value as Preferences['profileVisibility'] })
            }
          >
            {(['PUBLIC', 'TEAMS', 'PRIVATE'] as const).map((value) => (
              <option key={value} value={value}>
                {t(`settings.visibilityOptions.${value}`)}
              </option>
            ))}
          </NativeSelect>
        )}
      </Field>
      <div className="flex items-start justify-between gap-4">
        <div>
          <Label htmlFor={motionId}>{t('settings.reducedMotion')}</Label>
          <p className="mt-0.5 text-xs text-fg-2">{t('settings.reducedMotionHint')}</p>
        </div>
        <Switch
          id={motionId}
          checked={prefs.reducedMotion}
          onCheckedChange={(checked) => update({ reducedMotion: checked })}
        />
      </div>
      <div className="flex items-start justify-between gap-4">
        <div>
          <Label htmlFor={shareId}>{t('settings.shareLeetify')}</Label>
          <p className="mt-0.5 text-xs text-fg-2">{t('settings.shareLeetifyHint')}</p>
        </div>
        <Switch
          id={shareId}
          checked={prefs.shareLeetifyWithTeams}
          onCheckedChange={(checked) => update({ shareLeetifyWithTeams: checked })}
        />
      </div>
      {error ? (
        <Callout tone="danger" role="alert">
          {error}
        </Callout>
      ) : null}
    </div>
  );
}
