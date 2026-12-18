'use client';

import { parseSetpos, worldToRadar } from '@pika-tactics/validation';
import {
  Button,
  Callout,
  Field,
  Input,
  NativeSelect,
  Panel,
  PanelBody,
  PanelHeader,
  Textarea,
} from '@pika-tactics/ui';
import { Crosshair, Layers2, LocateFixed, Target } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, useTransition, type FormEvent } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { Link, useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type {
  GrenadeType,
  LineupClick,
  LineupDetail,
  LineupDifficulty,
  LineupMovement,
  LineupPoint,
  LineupSide,
  LineupSummary,
  Localized,
  MapDetail,
  MapFloor,
  MapSummary,
} from '@/lib/api-types';
import { GRENADE_TYPES } from './lineup-meta';
import { LineupRadar } from './lineup-radar';

export interface FormSpace {
  key: string;
  label: string;
  url: string;
}

const MOVEMENTS: readonly LineupMovement[] = ['STAND', 'CROUCH', 'JUMP', 'WALK', 'RUN', 'RUN_JUMP'];
const CLICKS: readonly LineupClick[] = ['LEFT', 'RIGHT', 'BOTH'];
const DIFFICULTIES: readonly LineupDifficulty[] = ['EASY', 'MEDIUM', 'HARD'];
const SIDES: readonly LineupSide[] = ['T', 'CT', 'BOTH'];

/** Points de départ d'une nouvelle lineup : à placer sur le radar. */
const DEFAULT_THROW: LineupPoint = { x: 512, y: 820, floor: 'MAIN' };
const DEFAULT_LANDING: LineupPoint = { x: 512, y: 300, floor: 'MAIN' };

const parseTags = (value: string) =>
  value
    .split(',')
    .map((tag) => tag.trim().toLowerCase())
    .filter(Boolean);

export function LineupForm({
  lineup,
  map: initialMap,
  maps = [],
  spaces = [],
  initialSpace,
}: {
  /** Absent : création. */
  lineup?: LineupDetail;
  map: MapDetail;
  maps?: MapSummary[];
  spaces?: FormSpace[];
  initialSpace?: string;
}) {
  const t = useTranslations('lineups');
  const tc = useTranslations('common');
  const locale = useLocale() as keyof Localized;
  const toMessage = useErrorMessage();
  const router = useRouter();
  const [map, setMap] = useState(initialMap);
  const [spaceKey, setSpaceKey] = useState(initialSpace ?? spaces[0]?.key ?? 'personal');
  const [title, setTitle] = useState(lineup?.title ?? '');
  const [description, setDescription] = useState(lineup?.description ?? '');
  const [grenade, setGrenade] = useState<GrenadeType>(lineup?.grenade ?? 'SMOKE');
  const [side, setSide] = useState<LineupSide>(lineup?.side ?? 'T');
  const [difficulty, setDifficulty] = useState<LineupDifficulty>(lineup?.difficulty ?? 'MEDIUM');
  const [movement, setMovement] = useState<LineupMovement>(lineup?.movement ?? 'STAND');
  const [click, setClick] = useState<LineupClick>(lineup?.click ?? 'LEFT');
  const [throwPoint, setThrowPoint] = useState<LineupPoint>(lineup?.throw ?? DEFAULT_THROW);
  const [landing, setLanding] = useState<LineupPoint>(lineup?.landing ?? DEFAULT_LANDING);
  const [floor, setFloor] = useState<MapFloor>(lineup?.landing.floor ?? 'MAIN');
  const [picking, setPicking] = useState<'throw' | 'landing' | null>(lineup ? null : 'throw');
  const [throwSpot, setThrowSpot] = useState(lineup?.throwSpot ?? '');
  const [aim, setAim] = useState(lineup?.aim ?? '');
  const [instructions, setInstructions] = useState(lineup?.instructions ?? '');
  const [setpos, setSetpos] = useState(lineup?.setpos ?? '');
  const [videoUrl, setVideoUrl] = useState(lineup?.videoUrl ?? '');
  const [tags, setTags] = useState(lineup?.tags.join(', ') ?? '');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const hasLower = map.lower !== null;
  const labels = { throw: t('fields.throw'), landing: t('fields.landing') };

  function changeMap(slug: string) {
    setError(null);
    startTransition(async () => {
      try {
        const detail = await apiFetch<MapDetail>(`/api/v1/maps/${encodeURIComponent(slug)}`);
        setMap(detail);
        if (!detail.lower) {
          setFloor('MAIN');
          setThrowPoint((point) => ({ ...point, floor: 'MAIN' }));
          setLanding((point) => ({ ...point, floor: 'MAIN' }));
        }
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  function pick(point: { x: number; y: number }) {
    if (picking === 'throw') {
      setThrowPoint({ ...point, floor });
      setPicking('landing');
    } else if (picking === 'landing') {
      setLanding({ ...point, floor });
      setPicking(null);
    }
  }

  function placeFromSetpos() {
    const command = parseSetpos(setpos);
    const position =
      command && map.calibration
        ? worldToRadar({ x: command.x, y: command.y }, map.calibration)
        : null;
    if (!position) {
      setNotice(t('fields.setposOutside'));
      return;
    }
    setNotice(null);
    setThrowPoint({ ...position, floor });
  }

  function payload() {
    return {
      title,
      description: description || null,
      side,
      grenade,
      difficulty,
      movement,
      click,
      throw: throwPoint,
      landing,
      throwSpot: throwSpot || null,
      aim: aim || null,
      instructions: instructions || null,
      setpos: setpos.trim() || null,
      videoUrl: videoUrl.trim() || null,
      tags: parseTags(tags),
    };
  }

  /** Modification : seuls les champs changés (changer le lancer remet la vérification à zéro). */
  function changes(current: LineupDetail) {
    const next = payload();
    const before: Record<keyof typeof next, unknown> = {
      title: current.title,
      description: current.description,
      side: current.side,
      grenade: current.grenade,
      difficulty: current.difficulty,
      movement: current.movement,
      click: current.click,
      throw: current.throw,
      landing: current.landing,
      throwSpot: current.throwSpot,
      aim: current.aim,
      instructions: current.instructions,
      setpos: current.setpos,
      videoUrl: current.videoUrl,
      tags: current.tags,
    };
    return Object.fromEntries(
      Object.entries(next).filter(
        ([key, value]) =>
          JSON.stringify(value) !== JSON.stringify(before[key as keyof typeof next]),
      ),
    );
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      try {
        if (lineup) {
          const patch = changes(lineup);
          if (Object.keys(patch).length > 0) {
            await apiFetch(`/api/v1/lineups/${lineup.id}`, { method: 'PATCH', json: patch });
          }
          router.push(`/utility/${lineup.id}`);
          router.refresh();
        } else {
          const space = spaces.find((candidate) => candidate.key === spaceKey);
          if (!space) return;
          const created = await apiFetch<LineupSummary>(space.url, {
            method: 'POST',
            json: { ...payload(), mapSlug: map.slug },
          });
          router.push(`/utility/${created.id}?created=1`);
        }
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  const setposReady = setpos.trim() !== '' && parseSetpos(setpos) !== null;
  const gameplayWarning =
    lineup && lineup.verification.status !== 'UNVERIFIED'
      ? ['grenade', 'movement', 'click', 'throw', 'landing', 'setpos'].some(
          (field) => field in changes(lineup),
        )
      : false;

  return (
    <form onSubmit={submit} className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="space-y-3 lg:sticky lg:top-4 lg:self-start">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={picking === 'throw' ? 'primary' : 'outline'}
            aria-pressed={picking === 'throw'}
            onClick={() => setPicking(picking === 'throw' ? null : 'throw')}
          >
            <Crosshair aria-hidden />
            {t('pick.throw')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={picking === 'landing' ? 'primary' : 'outline'}
            aria-pressed={picking === 'landing'}
            onClick={() => setPicking(picking === 'landing' ? null : 'landing')}
          >
            <Target aria-hidden />
            {t('pick.landing')}
          </Button>
          {hasLower ? (
            <div role="group" aria-label={t('fields.floor')} className="ml-auto flex gap-1">
              <Layers2 aria-hidden className="size-4 self-center text-fg-3" />
              {(['MAIN', 'LOWER'] as const).map((candidate) => (
                <Button
                  key={candidate}
                  type="button"
                  size="sm"
                  variant={floor === candidate ? 'primary' : 'ghost'}
                  aria-pressed={floor === candidate}
                  onClick={() => setFloor(candidate)}
                >
                  {t(`fields.floors.${candidate}`)}
                </Button>
              ))}
            </div>
          ) : null}
        </div>
        <LineupRadar
          map={map}
          grenade={grenade}
          throwPoint={throwPoint}
          landing={landing}
          floor={floor}
          picking={picking}
          onPick={pick}
          labels={labels}
          className="rounded-md border border-line"
        />
        <p className="text-xs text-fg-2" aria-live="polite">
          {picking ? t(`pick.active.${picking}`) : t('pick.hint')}
        </p>
        <p className="text-xs text-fg-3">{t('trajectoryNote')}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <PointInputs
            legend={t('fields.throw')}
            point={throwPoint}
            onChange={setThrowPoint}
            hasLower={hasLower}
          />
          <PointInputs
            legend={t('fields.landing')}
            point={landing}
            onChange={setLanding}
            hasLower={hasLower}
          />
        </div>
      </div>

      <div className="space-y-4">
        <Panel>
          <PanelHeader title={t('form.general')} />
          <PanelBody className="grid gap-4">
            <Field label={t('fields.title')}>
              {(field) => (
                <Input
                  {...field}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  required
                  minLength={2}
                  maxLength={80}
                />
              )}
            </Field>
            {!lineup ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={t('fields.space')}>
                  {(field) => (
                    <NativeSelect
                      {...field}
                      value={spaceKey}
                      onChange={(event) => setSpaceKey(event.target.value)}
                    >
                      {spaces.map((space) => (
                        <option key={space.key} value={space.key}>
                          {space.label}
                        </option>
                      ))}
                    </NativeSelect>
                  )}
                </Field>
                <Field label={t('fields.map')}>
                  {(field) => (
                    <NativeSelect
                      {...field}
                      value={map.slug}
                      onChange={(event) => changeMap(event.target.value)}
                    >
                      {maps.map((candidate) => (
                        <option key={candidate.slug} value={candidate.slug}>
                          {candidate.name[locale]}
                        </option>
                      ))}
                    </NativeSelect>
                  )}
                </Field>
              </div>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-3">
              <SelectField
                label={t('fields.grenade')}
                value={grenade}
                onChange={(value) => setGrenade(value as GrenadeType)}
                options={GRENADE_TYPES.map((type) => [type, t(`grenade.${type}`)])}
              />
              <SelectField
                label={t('fields.side')}
                value={side}
                onChange={(value) => setSide(value as LineupSide)}
                options={SIDES.map((value) => [value, t(`sideLong.${value}`)])}
              />
              <SelectField
                label={t('fields.difficulty')}
                value={difficulty}
                onChange={(value) => setDifficulty(value as LineupDifficulty)}
                options={DIFFICULTIES.map((value) => [value, t(`difficulty.${value}`)])}
              />
            </div>
            <Field label={t('fields.description')}>
              {(field) => (
                <Textarea
                  {...field}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  maxLength={500}
                  rows={2}
                />
              )}
            </Field>
            <Field label={t('fields.tags')} hint={t('fields.tagsHint')}>
              {(field) => (
                <Input {...field} value={tags} onChange={(event) => setTags(event.target.value)} />
              )}
            </Field>
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader title={t('form.throw')} />
          <PanelBody className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField
                label={t('fields.movement')}
                value={movement}
                onChange={(value) => setMovement(value as LineupMovement)}
                options={MOVEMENTS.map((value) => [value, t(`movement.${value}`)])}
              />
              <SelectField
                label={t('fields.click')}
                value={click}
                onChange={(value) => setClick(value as LineupClick)}
                options={CLICKS.map((value) => [value, t(`click.${value}`)])}
              />
            </div>
            <Field label={t('fields.throwSpot')} hint={t('fields.throwSpotHint')}>
              {(field) => (
                <Input
                  {...field}
                  value={throwSpot}
                  onChange={(event) => setThrowSpot(event.target.value)}
                  maxLength={120}
                />
              )}
            </Field>
            <Field label={t('fields.aim')} hint={t('fields.aimHint')}>
              {(field) => (
                <Textarea
                  {...field}
                  value={aim}
                  onChange={(event) => setAim(event.target.value)}
                  maxLength={300}
                  rows={2}
                />
              )}
            </Field>
            <Field label={t('fields.instructions')}>
              {(field) => (
                <Textarea
                  {...field}
                  value={instructions}
                  onChange={(event) => setInstructions(event.target.value)}
                  maxLength={2000}
                  rows={4}
                />
              )}
            </Field>
            <Field label={t('fields.setpos')} hint={t('fields.setposHint')}>
              {(field) => (
                <div className="flex flex-wrap gap-2">
                  <Input
                    {...field}
                    value={setpos}
                    onChange={(event) => setSetpos(event.target.value)}
                    maxLength={160}
                    spellCheck={false}
                    className="min-w-0 flex-1 font-mono text-xs"
                    placeholder="setpos -1196.97 -1468.03 -105.97;setang 3.23 -88.37 0"
                  />
                  {map.calibration ? (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!setposReady}
                      onClick={placeFromSetpos}
                    >
                      <LocateFixed aria-hidden />
                      {t('fields.fromSetpos')}
                    </Button>
                  ) : null}
                </div>
              )}
            </Field>
            {notice ? <Callout tone="warning">{notice}</Callout> : null}
            <Field label={t('fields.videoUrl')} hint={t('fields.videoHint')}>
              {(field) => (
                <Input
                  {...field}
                  type="url"
                  inputMode="url"
                  value={videoUrl}
                  onChange={(event) => setVideoUrl(event.target.value)}
                  maxLength={500}
                  placeholder="https://"
                />
              )}
            </Field>
          </PanelBody>
        </Panel>

        {gameplayWarning ? <Callout tone="warning">{t('form.resetWarning')}</Callout> : null}
        {error ? (
          <Callout tone="danger" role="alert">
            {error}
          </Callout>
        ) : null}
        <div className="flex flex-wrap justify-end gap-2">
          <Button asChild variant="ghost">
            <Link href={lineup ? `/utility/${lineup.id}` : '/utility'}>{tc('cancel')}</Link>
          </Button>
          <Button type="submit" variant="primary" loading={pending}>
            {lineup ? t('save') : t('create')}
          </Button>
        </div>
      </div>
    </form>
  );
}

function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: [string, string][];
}) {
  return (
    <Field label={label}>
      {(field) => (
        <NativeSelect {...field} value={value} onChange={(event) => onChange(event.target.value)}>
          {options.map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </NativeSelect>
      )}
    </Field>
  );
}

/** Saisie au clavier des coordonnées (alternative au clic sur le radar). */
function PointInputs({
  legend,
  point,
  onChange,
  hasLower,
}: {
  legend: string;
  point: LineupPoint;
  onChange: (point: LineupPoint) => void;
  hasLower: boolean;
}) {
  const t = useTranslations('lineups.fields');
  const number = (value: string) => Math.min(1024, Math.max(0, Number(value) || 0));
  return (
    <fieldset className="grid grid-cols-2 gap-2 rounded-md border border-line p-3">
      <legend className="px-1 text-xs font-medium text-fg-2">{legend}</legend>
      <label className="grid gap-1 text-xs text-fg-3">
        X
        <Input
          type="number"
          min={0}
          max={1024}
          step={0.1}
          value={point.x}
          onChange={(event) => onChange({ ...point, x: number(event.target.value) })}
          className="h-8 font-mono text-xs"
        />
      </label>
      <label className="grid gap-1 text-xs text-fg-3">
        Y
        <Input
          type="number"
          min={0}
          max={1024}
          step={0.1}
          value={point.y}
          onChange={(event) => onChange({ ...point, y: number(event.target.value) })}
          className="h-8 font-mono text-xs"
        />
      </label>
      {hasLower ? (
        <label className="col-span-2 grid gap-1 text-xs text-fg-3">
          {t('floor')}
          <NativeSelect
            value={point.floor}
            onChange={(event) =>
              onChange({ ...point, floor: event.target.value === 'LOWER' ? 'LOWER' : 'MAIN' })
            }
            className="h-8 text-xs"
          >
            <option value="MAIN">{t('floors.MAIN')}</option>
            <option value="LOWER">{t('floors.LOWER')}</option>
          </NativeSelect>
        </label>
      ) : null}
    </fieldset>
  );
}
