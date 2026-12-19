'use client';

import { BOARD_SIZE } from '@pika-tactics/tactical-engine';
import { mapCalloutsSchema, updateGameMapSchema, type MapCallout } from '@pika-tactics/validation';
import {
  Badge,
  Button,
  Callout,
  Field,
  Input,
  Panel,
  PanelBody,
  PanelHeader,
  cn,
} from '@pika-tactics/ui';
import { ImageUp, Trash2 } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useRef, useState, useTransition, type FormEvent, type PointerEvent } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type { AdminMap } from '@/lib/api-types';

const ACCEPTED = ['image/png', 'image/webp', 'image/jpeg'];
const MAX_BYTES = 12 * 1024 * 1024;

function numberOrNull(value: string): number | null {
  if (value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export function MapAdminEditor({ initial }: { initial: AdminMap }) {
  const t = useTranslations();
  const toMessage = useErrorMessage();
  const router = useRouter();
  const [map, setMap] = useState(initial);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const url = `/api/v1/admin/maps/${map.slug}`;

  function run(action: () => Promise<AdminMap | undefined>, success?: string) {
    setMessage(null);
    startTransition(async () => {
      try {
        // L'état local est mis à jour depuis la réponse de l'API, sans
        // rafraîchir la page (un remontage perdrait la saisie en cours).
        const next = await action();
        if (next) setMap(next);
        if (success) setMessage({ tone: 'success', text: success });
      } catch (caught) {
        setMessage({ tone: 'danger', text: toMessage(caught) });
      }
    });
  }

  function upload(file: File | undefined) {
    if (!file) return;
    if (!ACCEPTED.includes(file.type) || file.size > MAX_BYTES) {
      setMessage({ tone: 'danger', text: t('errors.VALIDATION_FAILED') });
      return;
    }
    run(
      () =>
        apiFetch<AdminMap>(`${url}/background`, {
          method: 'PUT',
          headers: { 'content-type': file.type },
          body: file,
        }),
      t('adminMaps.uploaded'),
    );
  }

  return (
    <div className="space-y-5">
      {message ? (
        <Callout tone={message.tone} role={message.tone === 'danger' ? 'alert' : 'status'}>
          {message.text}
        </Callout>
      ) : null}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <CalloutEditor
          map={map}
          pending={pending}
          onSave={(callouts) =>
            run(
              () => apiFetch<AdminMap>(url, { method: 'PATCH', json: { callouts } }),
              t('common.saved'),
            )
          }
        />
        <div className="space-y-5">
          <Panel>
            <PanelHeader title={t('adminMaps.background')} />
            <PanelBody className="space-y-3">
              {map.background ? (
                <p className="font-mono text-xs text-fg-2">
                  {map.background.mime} · {map.background.width}×{map.background.height} ·{' '}
                  {(map.background.bytes / 1024).toFixed(0)} Kio
                </p>
              ) : (
                <Badge>{t('adminMaps.noBackground')}</Badge>
              )}
              {map.lowerSourcePath ? (
                <p className="text-xs text-fg-2">
                  {t('adminMaps.lowerLevel')}{' '}
                  <span className="break-all font-mono">{map.lowerSourcePath}</span>
                </p>
              ) : null}
              <label className="block">
                <span className="sr-only">{t('adminMaps.upload')}</span>
                <input
                  type="file"
                  accept={ACCEPTED.join(',')}
                  disabled={pending}
                  onChange={(event) => {
                    upload(event.target.files?.[0]);
                    event.target.value = '';
                  }}
                  className="block w-full text-sm text-fg-2 file:mr-3 file:rounded-md file:border file:border-line-strong file:bg-raised file:px-3 file:py-2 file:font-display file:text-sm file:font-bold file:uppercase file:tracking-wider file:text-fg hover:file:bg-overlay"
                />
              </label>
              <p className="flex gap-2 text-xs text-fg-2">
                <ImageUp className="size-4 shrink-0" aria-hidden />
                {t('adminMaps.uploadHint')}
              </p>
            </PanelBody>
          </Panel>

          <Panel>
            <PanelHeader title={t('adminMaps.activation')} />
            <PanelBody className="space-y-3">
              <p className="text-sm text-fg-2">{t('adminMaps.activationHint')}</p>
              <div className="flex items-center justify-between gap-3">
                <Badge tone={map.active ? 'success' : 'neutral'}>
                  {map.active ? t('adminMaps.active') : t('adminMaps.inactive')}
                </Badge>
                <Button
                  variant={map.active ? 'secondary' : 'primary'}
                  size="sm"
                  disabled={pending || (!map.active && !map.background)}
                  onClick={() =>
                    run(() =>
                      apiFetch<AdminMap>(url, { method: 'PATCH', json: { active: !map.active } }),
                    )
                  }
                >
                  {map.active ? t('adminMaps.deactivate') : t('adminMaps.activate')}
                </Button>
              </div>
              <div className="space-y-2 border-t border-line pt-3">
                <p className="text-sm text-fg-2">{t('adminMaps.activeDutyHint')}</p>
                <div className="flex items-center justify-between gap-3">
                  <Badge tone={map.activeDuty ? 'accent' : 'neutral'}>
                    {map.activeDuty ? t('adminMaps.inActiveDuty') : t('adminMaps.notActiveDuty')}
                  </Badge>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={pending}
                    onClick={() =>
                      run(() =>
                        apiFetch<AdminMap>(url, {
                          method: 'PATCH',
                          json: { activeDuty: !map.activeDuty },
                        }),
                      )
                    }
                  >
                    {map.activeDuty
                      ? t('adminMaps.removeActiveDuty')
                      : t('adminMaps.addActiveDuty')}
                  </Button>
                </div>
              </div>
              <p className="text-xs text-fg-3">
                {t('adminMaps.strategies', { count: map.strategyCount })} ·{' '}
                {t('adminMaps.lineups', { count: map.lineupCount })}
              </p>
            </PanelBody>
          </Panel>

          <MapVersionPanel
            map={map}
            pending={pending}
            onConfirm={(confirmation) =>
              run(
                () =>
                  apiFetch<AdminMap>(`${url}/version`, {
                    method: 'POST',
                    json: { confirmation },
                  }),
                t('adminMaps.version.done'),
              )
            }
          />

          <ProvenanceForm
            map={map}
            pending={pending}
            onSubmit={(payload) =>
              run(
                () => apiFetch<AdminMap>(url, { method: 'PATCH', json: payload }),
                t('common.saved'),
              )
            }
            onInvalid={() => setMessage({ tone: 'danger', text: t('errors.VALIDATION_FAILED') })}
          />

          {map.strategyCount === 0 && map.lineupCount === 0 ? (
            <Panel className="border-danger/30">
              <PanelHeader title={t('adminMaps.deleteMap')} />
              <PanelBody>
                <Button
                  variant="danger"
                  size="sm"
                  disabled={pending}
                  onClick={() => {
                    if (!window.confirm(t('adminMaps.deleteMapConfirm', { slug: map.slug })))
                      return;
                    run(async () => {
                      await apiFetch(url, { method: 'DELETE' });
                      router.push('/admin/maps');
                      router.refresh();
                      return undefined;
                    });
                  }}
                >
                  <Trash2 aria-hidden />
                  {t('adminMaps.deleteMap')}
                </Button>
              </PanelBody>
            </Panel>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/**
 * Version de la disposition (ADR 0017) : incrémentée automatiquement quand
 * le radar ou la calibration change ; déclarable à la main après une mise à
 * jour de la carte en jeu. Les lineups vérifiées sur une version antérieure
 * passent « à revérifier ».
 */
function MapVersionPanel({
  map,
  pending,
  onConfirm,
}: {
  map: AdminMap;
  pending: boolean;
  onConfirm: (confirmation: string) => void;
}) {
  const t = useTranslations('adminMaps.version');
  const format = useFormatter();
  const [confirmation, setConfirmation] = useState('');
  return (
    <Panel>
      <PanelHeader title={t('title')} />
      <PanelBody className="space-y-3">
        <p className="font-mono text-sm text-fg">
          {t('current', { version: map.layoutVersion })}
          {map.layoutChangedAt
            ? ` · ${format.dateTime(new Date(map.layoutChangedAt), { dateStyle: 'medium' })}`
            : ''}
        </p>
        <p className="text-sm text-fg-2">{t('hint')}</p>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            onConfirm(confirmation);
            setConfirmation('');
          }}
        >
          <label className="grid min-w-0 flex-1 gap-1 text-xs text-fg-2">
            {t('confirm', { slug: map.slug })}
            <Input
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              autoComplete="off"
              className="h-9"
            />
          </label>
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={pending || confirmation !== map.slug}
          >
            {t('submit')}
          </Button>
        </form>
      </PanelBody>
    </Panel>
  );
}

function ProvenanceForm({
  map,
  pending,
  onSubmit,
  onInvalid,
}: {
  map: AdminMap;
  pending: boolean;
  onSubmit: (payload: Record<string, unknown>) => void;
  onInvalid: () => void;
}) {
  const t = useTranslations('adminMaps');
  const tc = useTranslations('common');
  const [name, setName] = useState(map.name);
  const [sourcePath, setSourcePath] = useState(map.sourcePath ?? '');
  const [gameBuild, setGameBuild] = useState(map.gameBuild ?? '');
  const [extractedAt, setExtractedAt] = useState(map.extractedAt ?? '');
  const [posX, setPosX] = useState(map.overviewPosX?.toString() ?? '');
  const [posY, setPosY] = useState(map.overviewPosY?.toString() ?? '');
  const [scale, setScale] = useState(map.overviewScale?.toString() ?? '');

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = updateGameMapSchema.safeParse({
      name,
      sourcePath: sourcePath.trim() || null,
      gameBuild: gameBuild.trim() || null,
      extractedAt: extractedAt || null,
      overviewPosX: numberOrNull(posX),
      overviewPosY: numberOrNull(posY),
      overviewScale: numberOrNull(scale),
    });
    if (!parsed.success) {
      onInvalid();
      return;
    }
    onSubmit(parsed.data);
  }

  return (
    <Panel>
      <PanelHeader title={t('provenance')} />
      <PanelBody>
        <form onSubmit={submit} className="grid gap-3" noValidate>
          <Field label={t('name')}>
            {(props) => (
              <Input
                {...props}
                value={name}
                maxLength={48}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <Field label={t('sourcePath')} hint={t('sourcePathHint')}>
            {(props) => (
              <Input
                {...props}
                value={sourcePath}
                maxLength={255}
                className="font-mono text-xs"
                onChange={(e) => setSourcePath(e.target.value)}
              />
            )}
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('gameBuild')}>
              {(props) => (
                <Input
                  {...props}
                  value={gameBuild}
                  maxLength={32}
                  className="font-mono text-sm"
                  onChange={(e) => setGameBuild(e.target.value)}
                />
              )}
            </Field>
            <Field label={t('extractedAt')}>
              {(props) => (
                <Input
                  {...props}
                  type="date"
                  value={extractedAt}
                  onChange={(e) => setExtractedAt(e.target.value)}
                />
              )}
            </Field>
          </div>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium text-fg">{t('calibration')}</legend>
            <p className="text-xs text-fg-2">{t('calibrationHint')}</p>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  [t('posX'), posX, setPosX],
                  [t('posY'), posY, setPosY],
                  [t('scale'), scale, setScale],
                ] as const
              ).map(([label, value, setter]) => (
                <Field key={label} label={label}>
                  {(props) => (
                    <Input
                      {...props}
                      inputMode="decimal"
                      value={value}
                      className="font-mono text-sm"
                      onChange={(e) => setter(e.target.value)}
                    />
                  )}
                </Field>
              ))}
            </div>
          </fieldset>
          <div className="flex justify-end">
            <Button type="submit" variant="primary" size="sm" loading={pending}>
              {tc('save')}
            </Button>
          </div>
        </form>
      </PanelBody>
    </Panel>
  );
}

function CalloutEditor({
  map,
  pending,
  onSave,
}: {
  map: AdminMap;
  pending: boolean;
  onSave: (callouts: MapCallout[]) => void;
}) {
  const t = useTranslations('adminMaps');
  const tErrors = useTranslations('errors');
  const [callouts, setCallouts] = useState<MapCallout[]>(map.callouts);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const surface = useRef<HTMLDivElement>(null);
  const dragging = useRef<string | null>(null);

  function toBoard(event: PointerEvent): { x: number; y: number } | null {
    const rect = surface.current?.getBoundingClientRect();
    if (!rect) return null;
    const clamp = (value: number) => Math.min(BOARD_SIZE, Math.max(0, Math.round(value)));
    return {
      x: clamp(((event.clientX - rect.left) / rect.width) * BOARD_SIZE),
      y: clamp(((event.clientY - rect.top) / rect.height) * BOARD_SIZE),
    };
  }

  function update(id: string, patch: Partial<MapCallout>) {
    setCallouts((current) =>
      current.map((callout) => (callout.id === id ? { ...callout, ...patch } : callout)),
    );
  }

  function addAt(event: PointerEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget && !(event.target instanceof HTMLImageElement)) return;
    const point = toBoard(event);
    if (!point) return;
    let index = callouts.length + 1;
    while (callouts.some((callout) => callout.id === `callout-${index}`)) index += 1;
    const id = `callout-${index}`;
    setCallouts((current) => [...current, { id, label: { fr: '', en: '' }, ...point }]);
    setSelected(id);
  }

  function save() {
    const parsed = mapCalloutsSchema.safeParse(callouts);
    if (!parsed.success) {
      setError(tErrors('VALIDATION_FAILED'));
      return;
    }
    setError(null);
    onSave(parsed.data);
  }

  return (
    <Panel>
      <PanelHeader
        title={t('calloutsTitle')}
        actions={
          <Button size="sm" variant="primary" loading={pending} onClick={save}>
            {t('saveCallouts')}
          </Button>
        }
      />
      <PanelBody className="space-y-4">
        <p className="text-sm text-fg-2">{t('calloutsHint')}</p>
        {error ? (
          <Callout tone="danger" role="alert">
            {error}
          </Callout>
        ) : null}
        <div
          ref={surface}
          onPointerDown={addAt}
          onPointerMove={(event) => {
            if (!dragging.current) return;
            const point = toBoard(event);
            if (point) update(dragging.current, point);
          }}
          onPointerUp={() => {
            dragging.current = null;
          }}
          className="tactical-grid relative mx-auto aspect-square w-full max-w-[720px] cursor-crosshair touch-none select-none overflow-hidden rounded-md border border-line bg-bg"
        >
          {map.background ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={map.background.url}
              alt=""
              draggable={false}
              className="pointer-events-auto absolute inset-0 size-full object-contain"
            />
          ) : (
            <p className="absolute inset-0 grid place-items-center text-sm text-fg-3">
              {t('noBackground')}
            </p>
          )}
          {callouts.map((callout) => (
            <button
              key={callout.id}
              type="button"
              aria-label={`${callout.label.fr || callout.id} (${callout.x}, ${callout.y})`}
              onPointerDown={(event) => {
                event.stopPropagation();
                event.currentTarget.setPointerCapture(event.pointerId);
                dragging.current = callout.id;
                setSelected(callout.id);
              }}
              onPointerMove={(event) => {
                if (dragging.current !== callout.id) return;
                const point = toBoard(event);
                if (point) update(callout.id, point);
              }}
              onPointerUp={() => {
                dragging.current = null;
              }}
              className={cn(
                'absolute -translate-x-1/2 -translate-y-1/2 cursor-grab whitespace-nowrap rounded-sm border px-1.5 py-0.5 text-[0.6875rem] font-medium shadow-pop focus-visible:outline-2 focus-visible:outline-accent',
                selected === callout.id
                  ? 'border-accent bg-accent text-accent-fg'
                  : 'border-line-strong bg-bg/85 text-fg',
              )}
              style={{
                left: `${(callout.x / BOARD_SIZE) * 100}%`,
                top: `${(callout.y / BOARD_SIZE) * 100}%`,
              }}
            >
              {callout.label.fr || callout.id}
            </button>
          ))}
        </div>

        {callouts.length === 0 ? (
          <p className="text-sm text-fg-2">{t('calloutsEmpty')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] text-sm">
              <thead>
                <tr className="text-left text-xs text-fg-2">
                  <th className="pb-2 font-medium">{t('calloutId')}</th>
                  <th className="pb-2 font-medium">{t('calloutFr')}</th>
                  <th className="pb-2 font-medium">{t('calloutEn')}</th>
                  <th className="pb-2 font-medium">x</th>
                  <th className="pb-2 font-medium">y</th>
                  <th className="pb-2" />
                </tr>
              </thead>
              <tbody>
                {callouts.map((callout) => (
                  <tr
                    key={callout.id}
                    className={cn(selected === callout.id && 'bg-accent/5')}
                    onFocus={() => setSelected(callout.id)}
                  >
                    <td className="py-1 pr-2">
                      <Input
                        aria-label={t('calloutId')}
                        value={callout.id}
                        maxLength={48}
                        className="h-8 font-mono text-xs"
                        onChange={(event) => {
                          const id = event.target.value.toLowerCase();
                          update(callout.id, { id });
                          setSelected(id);
                        }}
                      />
                    </td>
                    <td className="py-1 pr-2">
                      <Input
                        aria-label={t('calloutFr')}
                        value={callout.label.fr}
                        maxLength={40}
                        className="h-8 text-sm"
                        onChange={(event) =>
                          update(callout.id, {
                            label: { ...callout.label, fr: event.target.value },
                          })
                        }
                      />
                    </td>
                    <td className="py-1 pr-2">
                      <Input
                        aria-label={t('calloutEn')}
                        value={callout.label.en}
                        maxLength={40}
                        className="h-8 text-sm"
                        onChange={(event) =>
                          update(callout.id, {
                            label: { ...callout.label, en: event.target.value },
                          })
                        }
                      />
                    </td>
                    {(['x', 'y'] as const).map((axis) => (
                      <td key={axis} className="w-20 py-1 pr-2">
                        <Input
                          aria-label={axis}
                          type="number"
                          min={0}
                          max={BOARD_SIZE}
                          value={callout[axis]}
                          className="h-8 font-mono text-xs"
                          onChange={(event) =>
                            update(callout.id, {
                              [axis]: Math.min(
                                BOARD_SIZE,
                                Math.max(0, Number(event.target.value) || 0),
                              ),
                            })
                          }
                        />
                      </td>
                    ))}
                    <td className="py-1 text-right">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="size-8"
                        aria-label={`${t('deleteMap').split(' ')[0]} ${callout.id}`}
                        onClick={() =>
                          setCallouts((current) => current.filter((item) => item.id !== callout.id))
                        }
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PanelBody>
    </Panel>
  );
}
