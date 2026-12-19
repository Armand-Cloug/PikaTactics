'use client';

import {
  DECIDER_SIDE_RULES,
  MAX_VETO_POOL,
  MAX_VETO_STEPS,
  PICK_SIDE_RULES,
  VETO_ACTIONS,
  VETO_PRESETS,
  VETO_STARTERS,
  VETO_TEAMS,
  genericRule,
  matchVetoIssues,
  replayVeto,
  simulateVeto,
  vetoSideOf,
  type DeciderSideRule,
  type MatchFormat,
  type MatchVeto,
  type PickSideRule,
  type VetoAction,
  type VetoIssue,
  type VetoStarter,
  type VetoTeam,
} from '@pika-tactics/validation';
import {
  Badge,
  Button,
  Callout,
  NativeSelect,
  Panel,
  PanelBody,
  PanelHeader,
  Textarea,
  cn,
} from '@pika-tactics/ui';
import { ArrowDown, ArrowUp, Plus, RotateCcw, Undo2, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useMemo, useState } from 'react';
import { ApiClientError, apiFetch } from '@/lib/api-client';
import { errorReason } from '../events/event-meta';
import { useMutation } from '../events/use-mutation';

export interface VetoMap {
  slug: string;
  name: string;
  activeDuty: boolean;
}

type Draft = MatchVeto;

const clone = (veto: MatchVeto): Draft => structuredClone(veto);

/**
 * Atelier de veto d'un match : règle configurable (exemples à vérifier dans le
 * règlement de la compétition), pool, planification, simulation et veto réel.
 */
export function VetoWorkbench({
  matchId,
  format,
  veto,
  maps,
  canManage,
  teamLabel,
  opponent,
}: {
  matchId: string;
  format: MatchFormat;
  veto: MatchVeto;
  maps: VetoMap[];
  canManage: boolean;
  teamLabel: string;
  opponent: string;
}) {
  const t = useTranslations('matches.veto');
  const [draft, setDraft] = useState<Draft>(() => clone(veto));
  const [baseline, setBaseline] = useState(() => JSON.stringify(veto));
  const [conflict, setConflict] = useState(false);
  const { pending, error, run } = useMutation();
  const dirty = JSON.stringify(draft) !== baseline;
  const issues = useMemo(() => matchVetoIssues(draft, format), [draft, format]);
  const names = useMemo(() => new Map(maps.map((map) => [map.slug, map.name])), [maps]);
  const nameOf = (slug: string) => names.get(slug) ?? slug;
  const actorName = (actor: VetoStarter) => (actor === 'US' ? teamLabel : opponent);
  const update = (patch: (current: Draft) => Draft) => {
    setConflict(false);
    setDraft((current) => patch(clone(current)));
  };

  function save(confirmReplace = false) {
    run(
      () =>
        apiFetch(`/api/v1/matches/${matchId}/veto`, {
          method: 'PUT',
          json: { veto: draft, confirmReplace },
        }),
      {
        onDone: () => {
          setBaseline(JSON.stringify(draft));
          setConflict(false);
        },
        onError: (caught) => {
          if (
            caught instanceof ApiClientError &&
            caught.status === 409 &&
            errorReason(caught) === 'MAPS_HAVE_RESULTS'
          ) {
            setConflict(true);
            return t('mapsHaveResults');
          }
          return null;
        },
      },
    );
  }

  return (
    <div className="space-y-5">
      <Callout tone="warning" title={t('disclaimerTitle')}>
        {t('disclaimer')}
      </Callout>
      {issues.length > 0 ? <IssuesList issues={issues} nameOf={nameOf} /> : null}
      <div className="grid gap-5 2xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <RuleEditor format={format} draft={draft} canManage={canManage} onChange={update} />
        <PoolEditor draft={draft} maps={maps} canManage={canManage} onChange={update} />
      </div>
      <PlanEditor
        draft={draft}
        canManage={canManage}
        nameOf={nameOf}
        teamLabel={teamLabel}
        opponent={opponent}
        onChange={update}
      />
      <div className="grid gap-5 xl:grid-cols-2">
        <Simulation draft={draft} nameOf={nameOf} actorName={actorName} />
        <ResultRecorder
          draft={draft}
          canManage={canManage}
          nameOf={nameOf}
          actorName={actorName}
          onChange={update}
        />
      </div>
      {canManage && (dirty || conflict || error) ? (
        <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-end gap-3 border-t border-line bg-bg/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-md sm:border">
          {error ? (
            <p role="alert" className="mr-auto text-sm text-red-300">
              {error}
            </p>
          ) : dirty ? (
            <p className="mr-auto text-sm text-fg-2">{t('unsaved')}</p>
          ) : null}
          <Button
            variant="ghost"
            disabled={!dirty || pending}
            onClick={() => {
              setDraft(clone(JSON.parse(baseline) as MatchVeto));
              setConflict(false);
            }}
          >
            {t('discard')}
          </Button>
          {conflict ? (
            <Button variant="danger" disabled={pending} onClick={() => save(true)}>
              {t('replaceMaps')}
            </Button>
          ) : null}
          <Button
            variant="primary"
            disabled={!dirty || pending || issues.length > 0}
            onClick={() => save()}
          >
            {t('save')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function IssuesList({ issues, nameOf }: { issues: VetoIssue[]; nameOf: (slug: string) => string }) {
  const t = useTranslations('matches.veto.issues');
  return (
    <Callout tone="danger" title={t('title')}>
      <ul className="list-disc space-y-0.5 pl-4">
        {issues.map((issue, index) => (
          <li key={`${issue.code}-${index}`}>
            {issue.code === 'PLAYED_COUNT' || issue.code === 'POOL_SIZE'
              ? t(issue.code, { expected: issue.expected, actual: issue.actual })
              : issue.code === 'PLAN_OUTSIDE_POOL'
                ? t(issue.code, { maps: issue.maps.map(nameOf).join(', ') })
                : issue.code === 'RESULT_INVALID'
                  ? t(issue.code, { step: issue.index + 1 })
                  : t(issue.code)}
          </li>
        ))}
      </ul>
    </Callout>
  );
}

function RuleEditor({
  format,
  draft,
  canManage,
  onChange,
}: {
  format: MatchFormat;
  draft: Draft;
  canManage: boolean;
  onChange: (patch: (current: Draft) => Draft) => void;
}) {
  const t = useTranslations('matches.veto');
  const presetId = useId();
  const presets = VETO_PRESETS.filter((preset) => preset.format === format);
  const rule = draft.rule;
  const editable = canManage && !draft.result;
  const setStep = (index: number, patch: Partial<(typeof rule.steps)[number]>) =>
    onChange((current) => {
      const step = current.rule.steps[index];
      if (step) Object.assign(step, patch);
      current.rule.preset = null;
      return current;
    });

  return (
    <Panel aria-label={t('rule')}>
      <PanelHeader
        title={t('rule')}
        actions={
          <Badge tone={rule.preset ? 'accent' : 'neutral'}>
            {rule.preset ? t('exampleBadge') : t('customBadge')}
          </Badge>
        }
      />
      <PanelBody className="space-y-4">
        {editable ? (
          <div className="grid gap-1.5">
            <label htmlFor={presetId} className="text-sm font-medium text-fg">
              {t('startFrom')}
            </label>
            <NativeSelect
              id={presetId}
              value=""
              onChange={(event) => {
                const value = event.target.value;
                onChange((current) => {
                  const preset = VETO_PRESETS.find((entry) => entry.id === value);
                  current.rule = preset
                    ? structuredClone(preset.rule)
                    : genericRule(format, current.pool.length);
                  return current;
                });
              }}
            >
              <option value="" disabled>
                {t('choose')}
              </option>
              {presets.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {t(`presets.${preset.id}`, { pool: preset.poolSize })}
                </option>
              ))}
              <option value="generic">{t('genericRule', { pool: draft.pool.length })}</option>
            </NativeSelect>
            <p className="text-xs text-fg-2">{t('startFromHint')}</p>
          </div>
        ) : null}
        {draft.result && canManage ? <p className="text-xs text-fg-2">{t('ruleLocked')}</p> : null}
        <ol className="space-y-1.5">
          {rule.steps.map((step, index) => (
            <li
              key={index}
              className="grid grid-cols-[2rem_1fr] items-center gap-2 sm:grid-cols-[2rem_1fr_1fr_1.4fr]"
            >
              <span className="font-mono text-xs text-fg-3">{index + 1}.</span>
              {editable ? (
                <>
                  <NativeSelect
                    aria-label={t('stepTeam', { step: index + 1 })}
                    value={step.team}
                    onChange={(event) => setStep(index, { team: event.target.value as VetoTeam })}
                    className="h-9 text-sm"
                  >
                    {VETO_TEAMS.map((team) => (
                      <option key={team} value={team}>
                        {t(`teams.${team}`)}
                      </option>
                    ))}
                  </NativeSelect>
                  <NativeSelect
                    aria-label={t('stepAction', { step: index + 1 })}
                    value={step.action}
                    onChange={(event) =>
                      setStep(index, {
                        action: event.target.value as VetoAction,
                        side: event.target.value === 'BAN' ? 'UNSPECIFIED' : step.side,
                      })
                    }
                    className="col-start-2 h-9 text-sm sm:col-start-auto"
                  >
                    {VETO_ACTIONS.map((action) => (
                      <option key={action} value={action}>
                        {t(`actions.${action}`)}
                      </option>
                    ))}
                  </NativeSelect>
                  {step.action === 'PICK' ? (
                    <NativeSelect
                      aria-label={t('stepSide', { step: index + 1 })}
                      value={step.side}
                      onChange={(event) =>
                        setStep(index, { side: event.target.value as PickSideRule })
                      }
                      className="col-start-2 h-9 text-sm sm:col-start-auto"
                    >
                      {PICK_SIDE_RULES.map((side) => (
                        <option key={side} value={side}>
                          {t(`pickSides.${side}`)}
                        </option>
                      ))}
                    </NativeSelect>
                  ) : (
                    <span className="hidden sm:block" />
                  )}
                </>
              ) : (
                <span className="text-sm text-fg sm:col-span-3">
                  {t(`teams.${step.team}`)} · {t(`actions.${step.action}`)}
                  {step.action === 'PICK' ? ` · ${t(`pickSides.${step.side}`)}` : ''}
                </span>
              )}
            </li>
          ))}
          {rule.decider ? (
            <li className="grid grid-cols-[2rem_1fr] items-center gap-2 sm:grid-cols-[2rem_2fr_1.4fr]">
              <span className="font-mono text-xs text-fg-3">{rule.steps.length + 1}.</span>
              <span className="text-sm text-fg">{t('decider')}</span>
              {editable ? (
                <NativeSelect
                  aria-label={t('deciderSide')}
                  value={rule.decider.side}
                  onChange={(event) =>
                    onChange((current) => {
                      current.rule.decider = { side: event.target.value as DeciderSideRule };
                      current.rule.preset = null;
                      return current;
                    })
                  }
                  className="col-start-2 h-9 text-sm sm:col-start-auto"
                >
                  {DECIDER_SIDE_RULES.map((side) => (
                    <option key={side} value={side}>
                      {t(`deciderSides.${side}`)}
                    </option>
                  ))}
                </NativeSelect>
              ) : (
                <span className="text-sm text-fg-2">{t(`deciderSides.${rule.decider.side}`)}</span>
              )}
            </li>
          ) : null}
        </ol>
        {editable ? (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={rule.steps.length >= MAX_VETO_STEPS}
              onClick={() =>
                onChange((current) => {
                  const last = current.rule.steps.at(-1);
                  current.rule.steps.push({
                    team: last?.team === 'FIRST' ? 'SECOND' : 'FIRST',
                    action: 'BAN',
                    side: 'UNSPECIFIED',
                  });
                  current.rule.preset = null;
                  return current;
                })
              }
            >
              <Plus aria-hidden />
              {t('addStep')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={rule.steps.length === 0}
              onClick={() =>
                onChange((current) => {
                  current.rule.steps.pop();
                  current.rule.preset = null;
                  return current;
                })
              }
            >
              <X aria-hidden />
              {t('removeStep')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                onChange((current) => {
                  current.rule.decider = current.rule.decider ? null : { side: 'UNSPECIFIED' };
                  current.rule.preset = null;
                  return current;
                })
              }
            >
              {rule.decider ? t('removeDecider') : t('addDecider')}
            </Button>
          </div>
        ) : null}
      </PanelBody>
    </Panel>
  );
}

function PoolEditor({
  draft,
  maps,
  canManage,
  onChange,
}: {
  draft: Draft;
  maps: VetoMap[];
  canManage: boolean;
  onChange: (patch: (current: Draft) => Draft) => void;
}) {
  const t = useTranslations('matches.veto');
  const editable = canManage && !draft.result;
  const known = new Set(maps.map((map) => map.slug));
  const extra = draft.pool.filter((slug) => !known.has(slug));
  const activeDuty = maps.filter((map) => map.activeDuty).map((map) => map.slug);
  const expected = draft.rule.steps.length + (draft.rule.decider ? 1 : 0);
  const toggle = (slug: string) =>
    onChange((current) => {
      current.pool = current.pool.includes(slug)
        ? current.pool.filter((entry) => entry !== slug)
        : [...current.pool, slug];
      current.plan.ours = current.plan.ours.filter((entry) => current.pool.includes(entry));
      current.plan.theirs = current.plan.theirs.filter((entry) => current.pool.includes(entry));
      return current;
    });
  return (
    <Panel aria-label={t('pool')}>
      <PanelHeader
        title={t('pool')}
        actions={
          <span
            className={cn(
              'font-mono text-xs',
              draft.pool.length === expected ? 'text-fg-2' : 'text-red-300',
            )}
          >
            {t('poolCount', { count: draft.pool.length, expected })}
          </span>
        }
      />
      <PanelBody className="space-y-3">
        <ul className="grid grid-cols-2 gap-1.5 lg:grid-cols-3 2xl:grid-cols-2">
          {[...maps.map((map) => map.slug), ...extra].map((slug) => {
            const map = maps.find((entry) => entry.slug === slug);
            const checked = draft.pool.includes(slug);
            return (
              <li key={slug}>
                <label
                  className={cn(
                    'flex min-h-10 items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm',
                    checked ? 'border-accent/60 bg-accent/5 text-fg' : 'border-line text-fg-2',
                    editable ? 'cursor-pointer hover:bg-raised' : '',
                  )}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!editable || (!checked && draft.pool.length >= MAX_VETO_POOL)}
                    onChange={() => toggle(slug)}
                    className="size-4 accent-[var(--color-accent)]"
                  />
                  <span className="min-w-0 flex-1 truncate">{map?.name ?? slug}</span>
                  {map?.activeDuty ? <Badge>{t('activeDuty')}</Badge> : null}
                  {map ? null : <Badge tone="danger">{t('unavailableMap')}</Badge>}
                </label>
              </li>
            );
          })}
        </ul>
        {editable ? (
          <Button
            size="sm"
            variant="secondary"
            disabled={activeDuty.length === 0}
            onClick={() =>
              onChange((current) => {
                current.pool = [...activeDuty];
                current.plan.ours = current.plan.ours.filter((entry) => activeDuty.includes(entry));
                current.plan.theirs = current.plan.theirs.filter((entry) =>
                  activeDuty.includes(entry),
                );
                return current;
              })
            }
          >
            <RotateCcw aria-hidden />
            {t('useActiveDuty', { count: activeDuty.length })}
          </Button>
        ) : null}
        {activeDuty.length === 0 ? <p className="text-xs text-fg-2">{t('noActiveDuty')}</p> : null}
      </PanelBody>
    </Panel>
  );
}

function PreferenceList({
  label,
  hint,
  order,
  pool,
  editable,
  nameOf,
  onChange,
}: {
  label: string;
  hint: string;
  order: string[];
  pool: string[];
  editable: boolean;
  nameOf: (slug: string) => string;
  onChange: (next: string[]) => void;
}) {
  const t = useTranslations('matches.veto');
  const unranked = pool.filter((slug) => !order.includes(slug));
  const move = (index: number, delta: number) => {
    const next = [...order];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target] as string, next[index] as string];
    onChange(next);
  };
  return (
    <div className="space-y-2">
      <h3 className="eyebrow">{label}</h3>
      <p className="text-xs text-fg-2">{hint}</p>
      {order.length === 0 ? (
        <p className="text-sm text-fg-3">{t('noPreference')}</p>
      ) : (
        <ol className="space-y-1">
          {order.map((slug, index) => (
            <li
              key={slug}
              className="flex items-center gap-2 rounded-md border border-line bg-bg/40 px-2 py-1"
            >
              <span className="w-5 font-mono text-xs text-fg-3">{index + 1}</span>
              <span className="min-w-0 flex-1 truncate text-sm text-fg">{nameOf(slug)}</span>
              {editable ? (
                <>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={t('rankUp', { map: nameOf(slug) })}
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUp aria-hidden />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={t('rankDown', { map: nameOf(slug) })}
                    disabled={index === order.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown aria-hidden />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={t('unrank', { map: nameOf(slug) })}
                    onClick={() => onChange(order.filter((entry) => entry !== slug))}
                  >
                    <X aria-hidden />
                  </Button>
                </>
              ) : null}
            </li>
          ))}
        </ol>
      )}
      {editable && unranked.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {unranked.map((slug) => (
            <Button
              key={slug}
              size="sm"
              variant="outline"
              aria-label={t('rank', { map: nameOf(slug) })}
              onClick={() => onChange([...order, slug])}
            >
              <Plus aria-hidden />
              {nameOf(slug)}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function PlanEditor({
  draft,
  canManage,
  nameOf,
  teamLabel,
  opponent,
  onChange,
}: {
  draft: Draft;
  canManage: boolean;
  nameOf: (slug: string) => string;
  teamLabel: string;
  opponent: string;
  onChange: (patch: (current: Draft) => Draft) => void;
}) {
  const t = useTranslations('matches.veto');
  const notesId = useId();
  return (
    <Panel aria-label={t('plan')}>
      <PanelHeader title={t('plan')} />
      <PanelBody className="space-y-5">
        <div className="grid gap-5 md:grid-cols-2">
          <PreferenceList
            label={t('ours', { team: teamLabel })}
            hint={t('oursHint')}
            order={draft.plan.ours}
            pool={draft.pool}
            editable={canManage}
            nameOf={nameOf}
            onChange={(next) =>
              onChange((current) => {
                current.plan.ours = next;
                return current;
              })
            }
          />
          <PreferenceList
            label={t('theirs', { team: opponent })}
            hint={t('theirsHint')}
            order={draft.plan.theirs}
            pool={draft.pool}
            editable={canManage}
            nameOf={nameOf}
            onChange={(next) =>
              onChange((current) => {
                current.plan.theirs = next;
                return current;
              })
            }
          />
        </div>
        <div className="grid gap-1.5">
          <label htmlFor={notesId} className="text-sm font-medium text-fg">
            {t('planNotes')}
          </label>
          {canManage ? (
            <Textarea
              id={notesId}
              maxLength={2000}
              value={draft.plan.notes}
              onChange={(event) => {
                const value = event.target.value;
                onChange((current) => {
                  current.plan.notes = value;
                  return current;
                });
              }}
            />
          ) : (
            <p id={notesId} className="whitespace-pre-line text-sm text-fg-2">
              {draft.plan.notes || '—'}
            </p>
          )}
        </div>
      </PanelBody>
    </Panel>
  );
}

function Simulation({
  draft,
  nameOf,
  actorName,
}: {
  draft: Draft;
  nameOf: (slug: string) => string;
  actorName: (actor: VetoStarter) => string;
}) {
  const t = useTranslations('matches.veto');
  const starterId = useId();
  const [starter, setStarter] = useState<VetoStarter>(draft.starter ?? 'US');
  const simulation = simulateVeto(draft.rule, draft.pool, {
    starter,
    ours: draft.plan.ours,
    theirs: draft.plan.theirs,
  });
  return (
    <Panel aria-label={t('simulation')}>
      <PanelHeader title={t('simulation')} />
      <PanelBody className="space-y-3">
        <p className="text-xs text-fg-2">{t('simulationHint')}</p>
        <div className="grid gap-1.5">
          <label htmlFor={starterId} className="text-sm font-medium text-fg">
            {t('starter')}
          </label>
          <NativeSelect
            id={starterId}
            value={starter}
            onChange={(event) => setStarter(event.target.value as VetoStarter)}
          >
            {VETO_STARTERS.map((value) => (
              <option key={value} value={value}>
                {t('starts', { team: actorName(value) })}
              </option>
            ))}
          </NativeSelect>
        </div>
        <ol className="space-y-1">
          {simulation.state.done.map((step) => (
            <StepRow
              key={step.index}
              index={step.index}
              actor={actorName(vetoSideOf(step.team, starter))}
              action={step.action}
              map={nameOf(step.map)}
            />
          ))}
        </ol>
        {simulation.waitingFor ? (
          <Callout tone="info">
            {t('waitingFor', { team: actorName(simulation.waitingFor.actor) })}
          </Callout>
        ) : null}
        <PlayedMaps
          played={simulation.state.complete ? simulation.state.played : []}
          starter={starter}
          nameOf={nameOf}
          actorName={actorName}
        />
      </PanelBody>
    </Panel>
  );
}

function ResultRecorder({
  draft,
  canManage,
  nameOf,
  actorName,
  onChange,
}: {
  draft: Draft;
  canManage: boolean;
  nameOf: (slug: string) => string;
  actorName: (actor: VetoStarter) => string;
  onChange: (patch: (current: Draft) => Draft) => void;
}) {
  const t = useTranslations('matches.veto');
  const starterId = useId();
  const choices = draft.result ?? [];
  const replay = replayVeto(draft.rule, draft.pool, choices);
  const next = replay.state.next;
  const starter = draft.starter;
  return (
    <Panel aria-label={t('result')}>
      <PanelHeader
        title={t('result')}
        actions={
          replay.state.complete && choices.length > 0 ? (
            <Badge tone="success">{t('resultComplete')}</Badge>
          ) : null
        }
      />
      <PanelBody className="space-y-3">
        <p className="text-xs text-fg-2">{t('resultHint')}</p>
        <div className="grid gap-1.5">
          <label htmlFor={starterId} className="text-sm font-medium text-fg">
            {t('starterActual')}
          </label>
          <NativeSelect
            id={starterId}
            disabled={!canManage || choices.length > 0}
            value={starter ?? ''}
            onChange={(event) =>
              onChange((current) => {
                current.starter = (event.target.value || null) as VetoStarter | null;
                return current;
              })
            }
          >
            <option value="">{t('starterUnknown')}</option>
            {VETO_STARTERS.map((value) => (
              <option key={value} value={value}>
                {t('starts', { team: actorName(value) })}
              </option>
            ))}
          </NativeSelect>
        </div>
        {choices.length > 0 && starter ? (
          <ol className="space-y-1">
            {replay.state.done.map((step) => (
              <StepRow
                key={step.index}
                index={step.index}
                actor={actorName(vetoSideOf(step.team, starter))}
                action={step.action}
                map={nameOf(step.map)}
              />
            ))}
          </ol>
        ) : null}
        {canManage && starter && next ? (
          <div className="space-y-2 rounded-md border border-accent/40 bg-accent/5 p-3">
            <p className="text-sm font-medium text-fg" aria-live="polite">
              {t('turn', {
                step: next.index + 1,
                team: actorName(vetoSideOf(next.team, starter)),
                action: t(`actions.${next.action}`),
              })}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {replay.state.remaining.map((slug) => (
                <Button
                  key={slug}
                  size="sm"
                  variant={next.action === 'BAN' ? 'danger' : 'primary'}
                  onClick={() =>
                    onChange((current) => {
                      current.result = [...(current.result ?? []), slug];
                      return current;
                    })
                  }
                >
                  {nameOf(slug)}
                </Button>
              ))}
            </div>
          </div>
        ) : null}
        {canManage && !starter ? (
          <p className="text-sm text-fg-2">{t('chooseStarterFirst')}</p>
        ) : null}
        {canManage && choices.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                onChange((current) => {
                  const result = (current.result ?? []).slice(0, -1);
                  current.result = result.length > 0 ? result : null;
                  return current;
                })
              }
            >
              <Undo2 aria-hidden />
              {t('undo')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                onChange((current) => {
                  current.result = null;
                  return current;
                })
              }
            >
              <RotateCcw aria-hidden />
              {t('clearResult')}
            </Button>
          </div>
        ) : null}
        {!canManage && choices.length === 0 ? (
          <p className="text-sm text-fg-2">{t('noResult')}</p>
        ) : null}
        {starter && replay.state.complete && choices.length > 0 ? (
          <PlayedMaps
            played={replay.state.played}
            starter={starter}
            nameOf={nameOf}
            actorName={actorName}
          />
        ) : null}
      </PanelBody>
    </Panel>
  );
}

function StepRow({
  index,
  actor,
  action,
  map,
}: {
  index: number;
  actor: string;
  action: VetoAction;
  map: string;
}) {
  const t = useTranslations('matches.veto');
  return (
    <li className="grid grid-cols-[1.75rem_1fr_auto] items-center gap-2 text-sm">
      <span className="font-mono text-xs text-fg-3">{index + 1}.</span>
      <span className="min-w-0 truncate text-fg-2">
        {actor} · {t(`actions.${action}`)}
      </span>
      <Badge tone={action === 'BAN' ? 'danger' : 'success'}>{map}</Badge>
    </li>
  );
}

function PlayedMaps({
  played,
  starter,
  nameOf,
  actorName,
}: {
  played: ReturnType<typeof replayVeto>['state']['played'];
  starter: VetoStarter;
  nameOf: (slug: string) => string;
  actorName: (actor: VetoStarter) => string;
}) {
  const t = useTranslations('matches.veto');
  if (played.length === 0) return null;
  return (
    <div className="space-y-1.5 border-t border-line pt-3">
      <h3 className="eyebrow">{t('playedMaps')}</h3>
      <ol className="space-y-1">
        {played.map((entry, index) => (
          <li key={entry.map} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-mono text-xs text-fg-3">{t('mapNumber', { n: index + 1 })}</span>
            <span className="font-medium text-fg">{nameOf(entry.map)}</span>
            <span className="text-xs text-fg-2">
              {entry.pickedBy === 'DECIDER'
                ? t('deciderMap')
                : t('pickedBy', { team: actorName(vetoSideOf(entry.pickedBy, starter)) })}
            </span>
            {entry.pickedBy === 'DECIDER' ? (
              <Badge>{t(`deciderSides.${entry.side as DeciderSideRule}`)}</Badge>
            ) : (
              <Badge>{t(`pickSides.${entry.side as PickSideRule}`)}</Badge>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
