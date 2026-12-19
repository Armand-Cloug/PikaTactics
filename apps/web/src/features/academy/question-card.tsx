'use client';

import type { AnswerContent, BuyEvaluation } from '@pika-tactics/validation';
import { Button, Callout, Input, NativeSelect, cn } from '@pika-tactics/ui';
import { Check, X } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { Link } from '@/i18n/navigation';
import type {
  AnswerResult,
  AttemptQuestion,
  Localized,
  MapDetail,
  QuestionView,
} from '@/lib/api-types';
import { BuySimulator } from './buy-simulator';
import { MapTarget, type MapZone } from './map-target';

type Solution = {
  correct?: string | string[];
  zones?: MapZone[];
  pairs?: { left: string; right: string }[];
  value?: number;
  tolerance?: number;
  accepted?: string[];
  example?: string[];
};

type Draft = {
  choice: string | null;
  choices: string[];
  point: { x: number; y: number } | null;
  pairs: Record<string, string>;
  numeric: string;
  text: string;
  items: string[];
};

const EMPTY: Draft = {
  choice: null,
  choices: [],
  point: null,
  pairs: {},
  numeric: '',
  text: '',
  items: [],
};

/** Réponse soumise reconstituée à partir de la réponse enregistrée (relecture). */
function draftFromAnswer(answer: unknown): Draft {
  if (!answer || typeof answer !== 'object') return EMPTY;
  const value = answer as Record<string, unknown>;
  return {
    choice: typeof value.choice === 'string' ? value.choice : null,
    choices: Array.isArray(value.choices) ? (value.choices as string[]) : [],
    point:
      typeof value.x === 'number' && typeof value.y === 'number'
        ? { x: value.x, y: value.y }
        : null,
    pairs: Array.isArray(value.pairs)
      ? Object.fromEntries(
          (value.pairs as { left: string; right: string }[]).map((pair) => [pair.left, pair.right]),
        )
      : {},
    numeric: typeof value.value === 'number' ? String(value.value) : '',
    text: typeof value.text === 'string' ? value.text : '',
    items: Array.isArray(value.items) ? (value.items as string[]) : [],
  };
}

function toAnswer(view: QuestionView, draft: Draft): AnswerContent | null {
  switch (view.type) {
    case 'SINGLE':
    case 'CALLOUT':
      return draft.choice ? { type: view.type, choice: draft.choice } : null;
    case 'MULTIPLE':
      return draft.choices.length > 0 ? { type: 'MULTIPLE', choices: draft.choices } : null;
    case 'MAP_POINT':
      return draft.point ? { type: 'MAP_POINT', ...draft.point, floor: view.floor } : null;
    case 'MATCHING': {
      const pairs = view.left.flatMap((left) =>
        draft.pairs[left.id] ? [{ left: left.id, right: draft.pairs[left.id] ?? '' }] : [],
      );
      return pairs.length === view.left.length ? { type: 'MATCHING', pairs } : null;
    }
    case 'NUMERIC': {
      const value = Number(draft.numeric.replace(',', '.').replace(/\s/g, ''));
      return draft.numeric.trim() !== '' && Number.isFinite(value)
        ? { type: 'NUMERIC', value }
        : null;
    }
    case 'FREE_TEXT':
      return draft.text.trim()
        ? { type: 'FREE_TEXT', text: draft.text.trim().slice(0, 120) }
        : null;
    case 'BUY':
      return { type: 'BUY', items: draft.items };
  }
}

/**
 * Une question : saisie de la réponse puis correction (solution et
 * explication fournies par le serveur après la réponse).
 */
export function QuestionCard({
  question,
  maps,
  result,
  pending,
  onSubmit,
  index,
  total,
}: {
  question: Pick<AttemptQuestion, 'prompt' | 'view' | 'strategy'>;
  maps: Record<string, MapDetail>;
  result: AnswerResult | null;
  pending: boolean;
  onSubmit: (answer: AnswerContent) => void;
  index: number;
  total: number;
}) {
  const t = useTranslations('academy.player');
  const tb = useTranslations('academy.buy');
  const format = useFormatter();
  const [draft, setDraft] = useState<Draft>(() =>
    result ? draftFromAnswer(result.answer) : EMPTY,
  );
  const view = question.view;
  const answered = result !== null;
  const solution = (result?.solution ?? {}) as Solution;
  const answer = toAnswer(view, draft);
  const update = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }));

  function submit(event: FormEvent) {
    event.preventDefault();
    if (answer && !answered) onSubmit(answer);
  }

  const map = 'mapSlug' in view ? maps[view.mapSlug] : undefined;
  const correctIds = new Set(
    Array.isArray(solution.correct) ? solution.correct : solution.correct ? [solution.correct] : [],
  );

  const choiceList = (choices: { id: string; label: string }[], multiple: boolean) => (
    <fieldset className="grid content-start gap-2" disabled={answered || pending}>
      <legend className="sr-only">{t(multiple ? 'chooseMany' : 'chooseOne')}</legend>
      {multiple ? <p className="text-xs text-fg-3">{t('chooseMany')}</p> : null}
      {choices.map((choice) => {
        const selected = multiple ? draft.choices.includes(choice.id) : draft.choice === choice.id;
        const good = answered && correctIds.has(choice.id);
        const bad = answered && selected && !correctIds.has(choice.id);
        return (
          <label
            key={choice.id}
            className={cn(
              'flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2.5 text-sm transition-colors',
              good
                ? 'border-success bg-success/10 text-fg'
                : bad
                  ? 'border-danger bg-danger/10 text-fg'
                  : selected
                    ? 'border-accent bg-accent/10 text-fg'
                    : 'border-line bg-bg-2 text-fg hover:border-line-strong',
              answered ? 'cursor-default' : '',
            )}
          >
            <input
              type={multiple ? 'checkbox' : 'radio'}
              name={`choice-${index}`}
              checked={selected}
              onChange={() =>
                multiple
                  ? update({
                      choices: selected
                        ? draft.choices.filter((id) => id !== choice.id)
                        : [...draft.choices, choice.id],
                    })
                  : update({ choice: choice.id })
              }
              className="size-4 accent-[var(--color-accent)]"
            />
            <span className="flex-1">{choice.label}</span>
            {good ? (
              <Check aria-label={t('correctChoice')} className="size-4 text-green-300" />
            ) : null}
            {bad ? <X aria-label={t('wrongChoice')} className="size-4 text-red-300" /> : null}
          </label>
        );
      })}
    </fieldset>
  );

  return (
    <form onSubmit={submit} className="grid gap-4" aria-labelledby={`question-${index}`}>
      <div>
        <p className="font-mono text-xs text-fg-2">
          {t('questionOf', { current: index + 1, total })}
        </p>
        <h2 id={`question-${index}`} className="mt-1 text-lg font-semibold text-fg sm:text-xl">
          {question.prompt}
        </h2>
      </div>

      {view.type === 'SINGLE' || view.type === 'MULTIPLE'
        ? choiceList(view.choices, view.type === 'MULTIPLE')
        : null}

      {view.type === 'CALLOUT' ? (
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          {map ? (
            <MapTarget
              map={map}
              floor={view.floor}
              marker={view.marker}
              picked={null}
              label={t('calloutMap')}
            />
          ) : (
            <Callout tone="warning">{t('mapUnavailable')}</Callout>
          )}
          {choiceList(view.choices, false)}
        </div>
      ) : null}

      {view.type === 'MAP_POINT' ? (
        map ? (
          <div className="grid gap-2">
            <p className="text-xs text-fg-3">{t('mapHint')}</p>
            <MapTarget
              map={map}
              floor={view.floor}
              marker={view.marker}
              picked={draft.point}
              zones={answered ? solution.zones : undefined}
              onPick={answered || pending ? undefined : (point) => update({ point })}
              label={t('mapLabel')}
              correct={answered ? result.correct : null}
              className="mx-auto w-full max-w-xl"
            />
          </div>
        ) : (
          <Callout tone="warning">{t('mapUnavailable')}</Callout>
        )
      ) : null}

      {view.type === 'MATCHING' ? (
        <div className="grid gap-2">
          {view.left.map((left) => {
            const expected = solution.pairs?.find((pair) => pair.left === left.id)?.right;
            const given = draft.pairs[left.id];
            const good = answered && expected !== undefined && given === expected;
            return (
              <div
                key={left.id}
                className={cn(
                  'grid items-center gap-2 rounded-md border px-3 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]',
                  answered
                    ? good
                      ? 'border-success bg-success/10'
                      : 'border-danger bg-danger/10'
                    : 'border-line bg-bg-2',
                )}
              >
                <label htmlFor={`pair-${index}-${left.id}`} className="text-sm font-medium text-fg">
                  {left.label}
                </label>
                <NativeSelect
                  id={`pair-${index}-${left.id}`}
                  value={given ?? ''}
                  disabled={answered || pending}
                  onChange={(event) =>
                    update({ pairs: { ...draft.pairs, [left.id]: event.target.value } })
                  }
                >
                  <option value="">{t('pickPair')}</option>
                  {view.right.map((right) => (
                    <option key={right.id} value={right.id}>
                      {right.label}
                    </option>
                  ))}
                </NativeSelect>
                {answered && !good && expected ? (
                  <p className="text-xs text-fg-2 sm:col-span-2">
                    {t('expected', {
                      value: view.right.find((right) => right.id === expected)?.label ?? '',
                    })}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {view.type === 'NUMERIC' ? (
        <label className="grid max-w-xs gap-1 text-sm text-fg-2">
          {t('numericLabel')}
          <span className="flex items-center gap-2">
            <Input
              inputMode="decimal"
              value={draft.numeric}
              disabled={answered || pending}
              onChange={(event) => update({ numeric: event.target.value })}
              className="font-mono"
            />
            {view.unit ? <span className="font-mono text-fg">{view.unit}</span> : null}
          </span>
        </label>
      ) : null}

      {view.type === 'FREE_TEXT' ? (
        <label className="grid max-w-md gap-1 text-sm text-fg-2">
          {t('textLabel')}
          <Input
            value={draft.text}
            maxLength={120}
            autoComplete="off"
            disabled={answered || pending}
            onChange={(event) => update({ text: event.target.value })}
          />
        </label>
      ) : null}

      {view.type === 'BUY' ? (
        <BuySimulator
          view={view}
          items={draft.items}
          onChange={(items) => update({ items })}
          disabled={answered || pending}
        />
      ) : null}

      {result ? (
        <div role="status" className="grid gap-2">
          <Callout tone={result.correct ? 'success' : result.score > 0 ? 'warning' : 'danger'}>
            <strong>
              {result.correct
                ? t('correct')
                : result.score > 0
                  ? t('partial', {
                      score: format.number(result.score, { maximumFractionDigits: 2 }),
                    })
                  : t('incorrect')}
            </strong>
            {!result.correct && view.type === 'NUMERIC' && solution.value !== undefined ? (
              <span className="block">
                {t('expected', {
                  value: `${format.number(solution.value)}${view.unit ? ` ${view.unit}` : ''}${solution.tolerance ? ` ± ${format.number(solution.tolerance)}` : ''}`,
                })}
              </span>
            ) : null}
            {!result.correct && view.type === 'FREE_TEXT' && solution.accepted ? (
              <span className="block">
                {t('accepted', { values: solution.accepted.join(' · ') })}
              </span>
            ) : null}
            {!result.correct && view.type === 'BUY' ? (
              <BuyFeedback view={view} solution={solution} detail={result.detail} />
            ) : null}
          </Callout>
          {result.explanation ? <p className="text-sm text-fg-2">{result.explanation}</p> : null}
          {question.strategy ? (
            <p className="text-sm">
              {t('reviewStrategy')}{' '}
              <Link href={`/board/${question.strategy.id}`} className="text-accent hover:underline">
                {question.strategy.title}
              </Link>
            </p>
          ) : null}
        </div>
      ) : (
        <div className="flex justify-end">
          <Button type="submit" variant="primary" loading={pending} disabled={!answer}>
            {view.type === 'BUY' ? tb('validate') : t('submit')}
          </Button>
        </div>
      )}
    </form>
  );
}

function BuyFeedback({
  view,
  solution,
  detail,
}: {
  view: Extract<QuestionView, { type: 'BUY' }>;
  solution: Solution;
  detail: unknown;
}) {
  const t = useTranslations('academy.buy');
  const locale = useLocale() as keyof Localized;
  const buy =
    detail && typeof detail === 'object' && 'buy' in detail
      ? (
          detail as {
            buy: {
              missing?: BuyEvaluation['missing'];
              issue?: { item: string; issue: string } | null;
            };
          }
        ).buy
      : null;
  const name = (id: string) => view.items.find((item) => item.id === id)?.name[locale] ?? id;
  return (
    <span className="mt-1 grid gap-1">
      {buy?.issue ? <span>{t('refused', { item: name(buy.issue.item) })}</span> : null}
      {buy?.missing?.length ? (
        <span>
          {t('missing', { list: buy.missing.map((key) => t(`constraint.${key}`)).join(', ') })}
        </span>
      ) : null}
      {solution.example?.length ? (
        <span>{t('example', { list: solution.example.map(name).join(', ') })}</span>
      ) : null}
    </span>
  );
}
