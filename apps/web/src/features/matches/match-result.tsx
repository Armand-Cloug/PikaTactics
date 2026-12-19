'use client';

import {
  FORMAT_MAP_COUNT,
  MATCH_PICKS,
  MATCH_SIDES,
  type MatchFormat,
  type MatchPick,
  type MatchSide,
} from '@pika-tactics/validation';
import {
  Badge,
  Button,
  Callout,
  Field,
  Input,
  NativeSelect,
  Panel,
  PanelBody,
  PanelHeader,
} from '@pika-tactics/ui';
import { Link2, Plus, Trash2, Unlink } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { Link } from '@/i18n/navigation';
import { ApiClientError, apiFetch } from '@/lib/api-client';
import type { MatchMapView } from '@/lib/api-types';
import { errorReason, textOrNull } from '../events/event-meta';
import { useMutation } from '../events/use-mutation';

/** Matchs Leetify récents du demandeur (cache temporaire), proposés pour un lien. */
export interface LeetifyCandidate {
  id: string;
  finishedAt: string | null;
  mapName: string | null;
  scores: [number, number] | null;
}

export type LeetifyCandidates =
  | { state: 'ok'; matches: LeetifyCandidate[] }
  | { state: 'not_configured' | 'no_data' | 'unavailable' };

export function MatchResult({
  matchId,
  format,
  maps,
  pool,
  nameOf,
  canManage,
  hasVetoResult,
  leetify,
}: {
  matchId: string;
  format: MatchFormat;
  maps: MatchMapView[];
  pool: string[];
  nameOf: Record<string, string>;
  canManage: boolean;
  hasVetoResult: boolean;
  leetify: LeetifyCandidates;
}) {
  const t = useTranslations('matches.result');
  return (
    <div className="space-y-5">
      {maps.length === 0 ? (
        <Callout tone="info">{hasVetoResult ? t('noMapsVeto') : t('noMaps')}</Callout>
      ) : (
        <ol className="grid gap-4 lg:grid-cols-2">
          {maps.map((map) => (
            <MapResult
              key={map.id}
              matchId={matchId}
              map={map}
              name={nameOf[map.mapSlug] ?? map.mapSlug}
              canManage={canManage}
              leetify={leetify}
            />
          ))}
        </ol>
      )}
      {canManage ? (
        <MapsSelector
          matchId={matchId}
          format={format}
          maps={maps}
          pool={pool}
          nameOf={nameOf}
          hasVetoResult={hasVetoResult}
        />
      ) : null}
    </div>
  );
}

function MapResult({
  matchId,
  map,
  name,
  canManage,
  leetify,
}: {
  matchId: string;
  map: MatchMapView;
  name: string;
  canManage: boolean;
  leetify: LeetifyCandidates;
}) {
  const t = useTranslations('matches.result');
  const url = `/api/v1/matches/${matchId}/maps/${map.id}`;
  const [scoreUs, setScoreUs] = useState(map.scoreUs === null ? '' : String(map.scoreUs));
  const [scoreThem, setScoreThem] = useState(map.scoreThem === null ? '' : String(map.scoreThem));
  const [side, setSide] = useState<MatchSide | ''>(map.startingSide ?? '');
  const [notes, setNotes] = useState(map.notes ?? '');
  const { pending, error, run } = useMutation();
  const outcome =
    map.scoreUs !== null && map.scoreThem !== null && map.scoreUs !== map.scoreThem
      ? map.scoreUs > map.scoreThem
        ? 'win'
        : 'loss'
      : null;
  return (
    <li>
      <Panel aria-label={t('mapTitle', { n: map.position, map: name })}>
        <PanelHeader
          eyebrow={t('mapNumber', { n: map.position })}
          title={name}
          actions={
            <div className="flex flex-wrap justify-end gap-1.5">
              {map.pickedBy ? <Badge>{t(`picks.${map.pickedBy}`)}</Badge> : null}
              {outcome ? (
                <Badge tone={outcome === 'win' ? 'success' : 'danger'}>{t(outcome)}</Badge>
              ) : null}
            </div>
          }
        />
        <PanelBody className="space-y-4">
          {map.scoreUs !== null || map.scoreThem !== null ? (
            <p className="font-display text-3xl font-extrabold tabular-nums text-fg">
              {map.scoreUs ?? '—'} <span className="text-fg-3">:</span> {map.scoreThem ?? '—'}
            </p>
          ) : null}
          {canManage ? (
            <form
              className="grid gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                run(() =>
                  apiFetch(url, {
                    method: 'PATCH',
                    json: {
                      scoreUs: scoreUs === '' ? null : Number(scoreUs),
                      scoreThem: scoreThem === '' ? null : Number(scoreThem),
                      startingSide: side || null,
                      notes: textOrNull(notes),
                    },
                  }),
                );
              }}
            >
              <div className="grid grid-cols-3 gap-3">
                <Field label={t('scoreUs')}>
                  {(props) => (
                    <Input
                      {...props}
                      type="number"
                      min={0}
                      max={99}
                      inputMode="numeric"
                      value={scoreUs}
                      onChange={(event) => setScoreUs(event.target.value)}
                    />
                  )}
                </Field>
                <Field label={t('scoreThem')}>
                  {(props) => (
                    <Input
                      {...props}
                      type="number"
                      min={0}
                      max={99}
                      inputMode="numeric"
                      value={scoreThem}
                      onChange={(event) => setScoreThem(event.target.value)}
                    />
                  )}
                </Field>
                <Field label={t('startingSide')}>
                  {(props) => (
                    <NativeSelect
                      {...props}
                      value={side}
                      onChange={(event) => setSide(event.target.value as MatchSide | '')}
                    >
                      <option value="">—</option>
                      {MATCH_SIDES.map((value) => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ))}
                    </NativeSelect>
                  )}
                </Field>
              </div>
              <Field label={t('notes')}>
                {(props) => (
                  <Input
                    {...props}
                    maxLength={1000}
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                  />
                )}
              </Field>
              <Button type="submit" variant="secondary" size="sm" disabled={pending}>
                {t('saveMap')}
              </Button>
            </form>
          ) : (
            <>
              {map.startingSide ? (
                <p className="text-sm text-fg-2">{t('startedOn', { side: map.startingSide })}</p>
              ) : null}
              {map.notes ? <p className="text-sm text-fg-2">{map.notes}</p> : null}
            </>
          )}
          {error ? (
            <Callout tone="danger" role="alert">
              {error}
            </Callout>
          ) : null}
          <LeetifyLink url={`${url}/leetify`} map={map} leetify={leetify} />
        </PanelBody>
      </Panel>
    </li>
  );
}

/**
 * Lien vers un match Leetify : seul l'identifiant est enregistré. Le membre ne
 * peut lier qu'un match de son propre historique ; la consultation applique le
 * consentement de partage de celui qui l'a lié.
 */
function LeetifyLink({
  url,
  map,
  leetify,
}: {
  url: string;
  map: MatchMapView;
  leetify: LeetifyCandidates;
}) {
  const t = useTranslations('matches.result.leetify');
  const format = useFormatter();
  const selectId = useId();
  const [gameId, setGameId] = useState('');
  const { pending, error, run } = useMutation();
  const candidates =
    leetify.state === 'ok'
      ? leetify.matches.filter((match) => !match.mapName || match.mapName === map.mapSlug)
      : [];

  if (map.leetify) {
    return (
      <div className="space-y-2 rounded-md border border-leetify/40 p-3">
        <p className="flex flex-wrap items-center gap-2 text-sm text-fg-2">
          <Link2 className="size-4 text-leetify" aria-hidden />
          {t('linked', { name: map.leetify.linkedBy?.name ?? '—' })}
        </p>
        <div className="flex flex-wrap gap-2">
          {map.leetify.linkedBy ? (
            <Button asChild size="sm" variant="secondary">
              <Link
                href={`/analytics/players/${map.leetify.linkedBy.id}/matches/${encodeURIComponent(map.leetify.gameId)}`}
              >
                {t('open')}
              </Link>
            </Button>
          ) : null}
          {map.leetify.canUnlink ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => run(() => apiFetch(url, { method: 'DELETE' }))}
            >
              <Unlink aria-hidden />
              {t('unlink')}
            </Button>
          ) : null}
        </div>
        <p className="text-xs text-fg-3">{t('consentNote')}</p>
        {error ? (
          <p role="alert" className="text-sm text-red-300">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  if (leetify.state !== 'ok') {
    return <p className="text-xs text-fg-3">{t(`state.${leetify.state}`)}</p>;
  }

  return (
    <form
      className="space-y-2 rounded-md border border-line p-3"
      onSubmit={(event) => {
        event.preventDefault();
        run(() => apiFetch(url, { method: 'PUT', json: { gameId } }), {
          onDone: () => setGameId(''),
          onError: (caught) => {
            const reason = errorReason(caught);
            if (reason === 'LEETIFY_MATCH_NOT_IN_HISTORY') return t('notInHistory');
            if (reason === 'LEETIFY_MAP_MISMATCH') return t('mapMismatch');
            if (caught instanceof ApiClientError && caught.status === 503) return t('unavailable');
            return null;
          },
        });
      }}
    >
      <label htmlFor={selectId} className="text-sm font-medium text-fg">
        {t('link')}
      </label>
      {candidates.length === 0 ? (
        <p className="text-xs text-fg-2">{t('noCandidate')}</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          <NativeSelect
            id={selectId}
            className="min-w-0 flex-1"
            value={gameId}
            onChange={(event) => setGameId(event.target.value)}
          >
            <option value="" disabled>
              {t('choose')}
            </option>
            {candidates.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                {candidate.finishedAt
                  ? format.dateTime(new Date(candidate.finishedAt), {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })
                  : candidate.id}
                {candidate.scores ? ` · ${candidate.scores[0]}–${candidate.scores[1]}` : ''}
              </option>
            ))}
          </NativeSelect>
          <Button type="submit" size="sm" variant="secondary" disabled={pending || !gameId}>
            {t('linkAction')}
          </Button>
        </div>
      )}
      <p className="text-xs text-fg-3">{t('hint')}</p>
      {error ? (
        <p role="alert" className="text-sm text-red-300">
          {error}
        </p>
      ) : null}
    </form>
  );
}

/** Sélection manuelle des cartes jouées (sans veto saisi ou après coup). */
function MapsSelector({
  matchId,
  format,
  maps,
  pool,
  nameOf,
  hasVetoResult,
}: {
  matchId: string;
  format: MatchFormat;
  maps: MatchMapView[];
  pool: string[];
  nameOf: Record<string, string>;
  hasVetoResult: boolean;
}) {
  const t = useTranslations('matches.result');
  const [rows, setRows] = useState<{ mapSlug: string; pickedBy: MatchPick | '' }[]>(() =>
    maps.map((map) => ({ mapSlug: map.mapSlug, pickedBy: map.pickedBy ?? '' })),
  );
  const [confirm, setConfirm] = useState(false);
  const { pending, error, run } = useMutation();
  const max = FORMAT_MAP_COUNT[format];
  const available = pool.filter((slug) => !rows.some((row) => row.mapSlug === slug));

  function save(confirmReplace: boolean) {
    run(
      () =>
        apiFetch(`/api/v1/matches/${matchId}/maps`, {
          method: 'PUT',
          json: {
            maps: rows.map((row) => ({ mapSlug: row.mapSlug, pickedBy: row.pickedBy || null })),
            confirmReplace,
          },
        }),
      {
        onDone: () => setConfirm(false),
        onError: (caught) => {
          if (errorReason(caught) === 'MAPS_HAVE_RESULTS') {
            setConfirm(true);
            return t('mapsHaveResults');
          }
          return null;
        },
      },
    );
  }

  return (
    <Panel aria-label={t('selectMaps')}>
      <PanelHeader title={t('selectMaps')} />
      <PanelBody className="space-y-3">
        <p className="text-xs text-fg-2">
          {hasVetoResult ? t('selectMapsVetoHint') : t('selectMapsHint', { count: max })}
        </p>
        <ol className="space-y-2">
          {rows.map((row, index) => (
            <li key={row.mapSlug} className="flex flex-wrap items-center gap-2">
              <span className="w-16 font-mono text-xs text-fg-3">
                {t('mapNumber', { n: index + 1 })}
              </span>
              <span className="min-w-0 flex-1 truncate text-sm text-fg">
                {nameOf[row.mapSlug] ?? row.mapSlug}
              </span>
              <NativeSelect
                aria-label={t('pickedByLabel', { map: nameOf[row.mapSlug] ?? row.mapSlug })}
                className="h-9 w-40 text-sm"
                value={row.pickedBy}
                onChange={(event) =>
                  setRows(
                    rows.map((entry, position) =>
                      position === index
                        ? { ...entry, pickedBy: event.target.value as MatchPick | '' }
                        : entry,
                    ),
                  )
                }
              >
                <option value="">—</option>
                {MATCH_PICKS.map((pick) => (
                  <option key={pick} value={pick}>
                    {t(`picks.${pick}`)}
                  </option>
                ))}
              </NativeSelect>
              <Button
                size="icon"
                variant="ghost"
                aria-label={t('removeMap', { map: nameOf[row.mapSlug] ?? row.mapSlug })}
                onClick={() => setRows(rows.filter((_, position) => position !== index))}
              >
                <Trash2 aria-hidden />
              </Button>
            </li>
          ))}
        </ol>
        {rows.length < max && available.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {available.map((slug) => (
              <Button
                key={slug}
                size="sm"
                variant="outline"
                onClick={() => setRows([...rows, { mapSlug: slug, pickedBy: '' }])}
              >
                <Plus aria-hidden />
                {nameOf[slug] ?? slug}
              </Button>
            ))}
          </div>
        ) : null}
        {error ? (
          <Callout tone="danger" role="alert">
            {error}
          </Callout>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" disabled={pending} onClick={() => save(false)}>
            {t('saveMaps')}
          </Button>
          {confirm ? (
            <Button variant="danger" size="sm" disabled={pending} onClick={() => save(true)}>
              {t('replaceMaps')}
            </Button>
          ) : null}
        </div>
      </PanelBody>
    </Panel>
  );
}
