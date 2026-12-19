'use client';

import type { QuestionContent } from '@pika-tactics/validation';
import { Button, Callout, Field, Input, NativeSelect, Textarea, cn } from '@pika-tactics/ui';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { apiFetch } from '@/lib/api-client';
import type {
  Localized,
  MapDetail,
  MapSummary,
  QuizDetail,
  QuizQuestionDetail,
} from '@/lib/api-types';
import { MapTarget } from './map-target';

/** Types saisis dans l'éditeur (l'achat sous contrainte est réservé aux exercices générés). */
const EDITOR_TYPES = [
  'SINGLE',
  'MULTIPLE',
  'MAP_POINT',
  'CALLOUT',
  'MATCHING',
  'NUMERIC',
  'FREE_TEXT',
] as const;
type EditorType = (typeof EDITOR_TYPES)[number];

interface DraftQuestion {
  key: string;
  prompt: string;
  explanation: string;
  strategyId: string;
  content: QuestionContent;
}

let counter = 0;
const nextKey = () => {
  counter += 1;
  return `q${Date.now().toString(36)}${counter}`;
};

function defaultContent(type: EditorType, mapSlug: string): QuestionContent {
  switch (type) {
    case 'SINGLE':
      return {
        type,
        choices: [
          { id: 'a', label: '' },
          { id: 'b', label: '' },
        ],
        correct: 'a',
      };
    case 'MULTIPLE':
      return {
        type,
        choices: [
          { id: 'a', label: '' },
          { id: 'b', label: '' },
          { id: 'c', label: '' },
        ],
        correct: ['a'],
      };
    case 'MAP_POINT':
      return {
        type,
        mapSlug,
        floor: 'MAIN',
        marker: null,
        zones: [{ x: 512, y: 512, radius: 60 }],
      };
    case 'CALLOUT':
      return {
        type,
        mapSlug,
        floor: 'MAIN',
        marker: { x: 512, y: 512 },
        choices: [
          { id: 'a', label: '' },
          { id: 'b', label: '' },
        ],
        correct: 'a',
      };
    case 'MATCHING':
      return {
        type,
        pairs: [
          { id: 'p1', left: '', right: '' },
          { id: 'p2', left: '', right: '' },
        ],
      };
    case 'NUMERIC':
      return { type, value: 0, tolerance: 0, unit: null };
    case 'FREE_TEXT':
      return { type, accepted: [''] };
  }
}

function fromDetail(question: QuizQuestionDetail): DraftQuestion | null {
  if (!question.content) return null;
  return {
    key: question.id,
    prompt: question.prompt,
    explanation: question.explanation ?? '',
    strategyId: question.strategy?.id ?? '',
    content: question.content,
  };
}

const nextChoiceId = (ids: string[]) => {
  for (const letter of 'abcdefghijklmnop') if (!ids.includes(letter)) return letter;
  return `c${ids.length + 1}`;
};

/** Éditeur des questions d'un quiz : liste complète enregistrée d'un bloc. */
export function QuizEditor({
  quiz,
  maps,
  mapDetails,
  strategies,
  onSaved,
}: {
  quiz: QuizDetail;
  maps: MapSummary[];
  mapDetails: Record<string, MapDetail>;
  strategies: { id: string; title: string }[];
  onSaved: (quiz: QuizDetail) => void;
}) {
  const t = useTranslations('academy.editor');
  const tc = useTranslations('common');
  const toMessage = useErrorMessage();
  const [questions, setQuestions] = useState<DraftQuestion[]>(() =>
    (quiz.questions ?? []).flatMap((question) => fromDetail(question) ?? []),
  );
  const [type, setType] = useState<EditorType>('SINGLE');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  const defaultMap = maps[0]?.slug ?? '';

  const update = (key: string, patch: Partial<DraftQuestion>) =>
    setQuestions((list) => list.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  const updateContent = (key: string, content: QuestionContent) => update(key, { content });
  const move = (index: number, delta: number) =>
    setQuestions((list) => {
      const target = index + delta;
      if (target < 0 || target >= list.length) return list;
      const copy = [...list];
      const [item] = copy.splice(index, 1);
      if (item) copy.splice(target, 0, item);
      return copy;
    });

  function save(status?: 'DRAFT' | 'PUBLISHED') {
    setError(null);
    setSaved(false);
    startTransition(async () => {
      try {
        const updated = await apiFetch<QuizDetail>(`/api/v1/quizzes/${quiz.id}`, {
          method: 'PATCH',
          json: {
            questions: questions.map((question) => ({
              prompt: question.prompt.trim(),
              explanation: question.explanation.trim() || null,
              strategyId: question.strategyId || null,
              content:
                question.content.type === 'FREE_TEXT'
                  ? {
                      ...question.content,
                      accepted: question.content.accepted
                        .map((item) => item.trim())
                        .filter(Boolean),
                    }
                  : question.content,
            })),
            ...(status ? { status } : {}),
          },
        });
        setSaved(true);
        onSaved(updated);
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  return (
    <div className="grid gap-4">
      {questions.length === 0 ? <p className="text-sm text-fg-2">{t('empty')}</p> : null}
      <ol className="grid gap-4">
        {questions.map((question, index) => (
          <li key={question.key} className="grid gap-3 rounded-md border border-line bg-bg-2 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs text-accent">{index + 1}</span>
              <span className="eyebrow">{t(`types.${question.content.type}`)}</span>
              <div className="ml-auto flex gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t('moveUp')}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  <ArrowUp aria-hidden />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t('moveDown')}
                  disabled={index === questions.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDown aria-hidden />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t('remove')}
                  onClick={() =>
                    setQuestions((list) => list.filter((item) => item.key !== question.key))
                  }
                >
                  <Trash2 aria-hidden />
                </Button>
              </div>
            </div>
            <Field label={t('prompt')}>
              {(props) => (
                <Input
                  {...props}
                  value={question.prompt}
                  maxLength={500}
                  onChange={(event) => update(question.key, { prompt: event.target.value })}
                />
              )}
            </Field>
            <ContentEditor
              content={question.content}
              maps={maps}
              mapDetails={mapDetails}
              onChange={(content) => updateContent(question.key, content)}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('explanation')} hint={t('explanationHint')}>
                {(props) => (
                  <Textarea
                    {...props}
                    rows={2}
                    value={question.explanation}
                    maxLength={1000}
                    onChange={(event) => update(question.key, { explanation: event.target.value })}
                  />
                )}
              </Field>
              <Field label={t('strategy')} hint={t('strategyHint')}>
                {(props) => (
                  <NativeSelect
                    {...props}
                    value={question.strategyId}
                    onChange={(event) => update(question.key, { strategyId: event.target.value })}
                  >
                    <option value="">{t('noStrategy')}</option>
                    {strategies.map((strategy) => (
                      <option key={strategy.id} value={strategy.id}>
                        {strategy.title}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </Field>
            </div>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-end gap-2 rounded-md border border-dashed border-line p-3">
        <label className="grid gap-1 text-xs text-fg-2">
          {t('newType')}
          <NativeSelect
            value={type}
            onChange={(event) => setType(event.target.value as EditorType)}
            className="h-9"
          >
            {EDITOR_TYPES.filter((value) =>
              value === 'MAP_POINT' || value === 'CALLOUT' ? defaultMap : true,
            ).map((value) => (
              <option key={value} value={value}>
                {t(`types.${value}`)}
              </option>
            ))}
          </NativeSelect>
        </label>
        <Button
          variant="outline"
          disabled={questions.length >= 50}
          onClick={() =>
            setQuestions((list) => [
              ...list,
              {
                key: nextKey(),
                prompt: '',
                explanation: '',
                strategyId: '',
                content: defaultContent(type, defaultMap),
              },
            ])
          }
        >
          <Plus aria-hidden />
          {t('add')}
        </Button>
        <span className="text-xs text-fg-3">{t('limit', { count: questions.length })}</span>
      </div>
      {error ? (
        <Callout tone="danger" role="alert">
          {error}
        </Callout>
      ) : null}
      {saved ? <Callout tone="success">{tc('saved')}</Callout> : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="primary" loading={pending} onClick={() => save()}>
          {t('save')}
        </Button>
        {quiz.status === 'DRAFT' ? (
          <Button
            variant="outline"
            disabled={pending || questions.length === 0}
            onClick={() => save('PUBLISHED')}
          >
            {t(quiz.scope.type === 'team' ? 'saveAndPublishTeam' : 'saveAndPublish')}
          </Button>
        ) : (
          <Button variant="ghost" disabled={pending} onClick={() => save('DRAFT')}>
            {t('backToDraft')}
          </Button>
        )}
      </div>
    </div>
  );
}

function ContentEditor({
  content,
  maps,
  mapDetails,
  onChange,
}: {
  content: QuestionContent;
  maps: MapSummary[];
  mapDetails: Record<string, MapDetail>;
  onChange: (content: QuestionContent) => void;
}) {
  const t = useTranslations('academy.editor');
  const locale = useLocale() as keyof Localized;
  switch (content.type) {
    case 'SINGLE':
    case 'MULTIPLE':
    case 'CALLOUT': {
      const multiple = content.type === 'MULTIPLE';
      const isCorrect = (id: string) =>
        multiple ? (content.correct as string[]).includes(id) : content.correct === id;
      const setCorrect = (id: string) => {
        if (content.type === 'MULTIPLE') {
          const current = content.correct;
          const next = current.includes(id)
            ? current.filter((item) => item !== id)
            : [...current, id];
          onChange({ ...content, correct: next.length ? next : current });
        } else {
          onChange({ ...content, correct: id });
        }
      };
      const choices = (
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm text-fg-2">
            {t(multiple ? 'choicesMany' : 'choicesOne')}
          </legend>
          {content.choices.map((choice, index) => (
            <div key={choice.id} className="flex items-center gap-2">
              <input
                type={multiple ? 'checkbox' : 'radio'}
                checked={isCorrect(choice.id)}
                onChange={() => setCorrect(choice.id)}
                aria-label={t('markCorrect', { number: index + 1 })}
                className="size-4 accent-[var(--color-accent)]"
              />
              <Input
                value={choice.label}
                maxLength={120}
                aria-label={t('choiceLabel', { number: index + 1 })}
                onChange={(event) =>
                  onChange({
                    ...content,
                    choices: content.choices.map((item) =>
                      item.id === choice.id ? { ...item, label: event.target.value } : item,
                    ),
                  } as QuestionContent)
                }
              />
              <Button
                size="sm"
                variant="ghost"
                aria-label={t('removeChoice', { number: index + 1 })}
                disabled={content.choices.length <= 2}
                onClick={() => {
                  const remaining = content.choices.filter((item) => item.id !== choice.id);
                  const first = remaining[0]?.id ?? 'a';
                  if (content.type === 'MULTIPLE') {
                    const correct = content.correct.filter((id) => id !== choice.id);
                    onChange({
                      ...content,
                      choices: remaining,
                      correct: correct.length ? correct : [first],
                    });
                  } else {
                    onChange({
                      ...content,
                      choices: remaining,
                      correct: content.correct === choice.id ? first : content.correct,
                    } as QuestionContent);
                  }
                }}
              >
                <Trash2 aria-hidden />
              </Button>
            </div>
          ))}
          <Button
            size="sm"
            variant="ghost"
            className="justify-self-start"
            disabled={content.choices.length >= 8}
            onClick={() =>
              onChange({
                ...content,
                choices: [
                  ...content.choices,
                  { id: nextChoiceId(content.choices.map((item) => item.id)), label: '' },
                ],
              } as QuestionContent)
            }
          >
            <Plus aria-hidden />
            {t('addChoice')}
          </Button>
        </fieldset>
      );
      if (content.type !== 'CALLOUT') return choices;
      const map = mapDetails[content.mapSlug];
      return (
        <div className="grid gap-3 md:grid-cols-2">
          <div className="grid gap-2">
            <MapSelect
              maps={maps}
              value={content.mapSlug}
              locale={locale}
              onChange={(mapSlug) => onChange({ ...content, mapSlug })}
            />
            {map ? (
              <MapTarget
                map={map}
                floor={content.floor}
                marker={null}
                picked={content.marker}
                onPick={(marker) => onChange({ ...content, marker })}
                label={t('markerLabel')}
              />
            ) : (
              <p className="text-xs text-fg-3">{t('mapAfterSave')}</p>
            )}
            <p className="text-xs text-fg-3">{t('markerHint')}</p>
          </div>
          {choices}
        </div>
      );
    }
    case 'MAP_POINT': {
      const map = mapDetails[content.mapSlug];
      const zone = content.zones[0] ?? { x: 512, y: 512, radius: 60 };
      return (
        <div className="grid gap-3 md:grid-cols-2">
          <div className="grid gap-2">
            <MapSelect
              maps={maps}
              value={content.mapSlug}
              locale={locale}
              onChange={(mapSlug) => onChange({ ...content, mapSlug })}
            />
            {map ? (
              <MapTarget
                map={map}
                floor={content.floor}
                marker={content.marker}
                picked={{ x: zone.x, y: zone.y }}
                zones={content.zones}
                onPick={(point) =>
                  onChange({
                    ...content,
                    zones: [{ ...zone, ...point }, ...content.zones.slice(1)],
                  })
                }
                label={t('zoneLabel')}
              />
            ) : (
              <p className="text-xs text-fg-3">{t('mapAfterSave')}</p>
            )}
          </div>
          <div className="grid content-start gap-3">
            <p className="text-sm text-fg-2">{t('zoneHint')}</p>
            <label className="grid gap-1 text-sm text-fg-2">
              {t('radius', { value: zone.radius })}
              <input
                type="range"
                min={8}
                max={300}
                step={1}
                value={zone.radius}
                onChange={(event) =>
                  onChange({
                    ...content,
                    zones: [
                      { ...zone, radius: Number(event.target.value) },
                      ...content.zones.slice(1),
                    ],
                  })
                }
                className="accent-[var(--color-accent)]"
              />
            </label>
            {map?.lower ? (
              <label className="grid gap-1 text-sm text-fg-2">
                {t('floor')}
                <NativeSelect
                  value={content.floor}
                  onChange={(event) =>
                    onChange({ ...content, floor: event.target.value as 'MAIN' | 'LOWER' })
                  }
                >
                  <option value="MAIN">{t('floors.MAIN')}</option>
                  <option value="LOWER">{t('floors.LOWER')}</option>
                </NativeSelect>
              </label>
            ) : null}
          </div>
        </div>
      );
    }
    case 'MATCHING':
      return (
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm text-fg-2">{t('pairs')}</legend>
          {content.pairs.map((pair, index) => (
            <div key={pair.id} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2">
              <Input
                value={pair.left}
                maxLength={120}
                aria-label={t('pairLeft', { number: index + 1 })}
                onChange={(event) =>
                  onChange({
                    ...content,
                    pairs: content.pairs.map((item) =>
                      item.id === pair.id ? { ...item, left: event.target.value } : item,
                    ),
                  })
                }
              />
              <Input
                value={pair.right}
                maxLength={120}
                aria-label={t('pairRight', { number: index + 1 })}
                onChange={(event) =>
                  onChange({
                    ...content,
                    pairs: content.pairs.map((item) =>
                      item.id === pair.id ? { ...item, right: event.target.value } : item,
                    ),
                  })
                }
              />
              <Button
                size="sm"
                variant="ghost"
                aria-label={t('removePair', { number: index + 1 })}
                disabled={content.pairs.length <= 2}
                onClick={() =>
                  onChange({
                    ...content,
                    pairs: content.pairs.filter((item) => item.id !== pair.id),
                  })
                }
              >
                <Trash2 aria-hidden />
              </Button>
            </div>
          ))}
          <Button
            size="sm"
            variant="ghost"
            className="justify-self-start"
            disabled={content.pairs.length >= 8}
            onClick={() => {
              const ids = content.pairs.map((item) => item.id);
              let n = content.pairs.length + 1;
              while (ids.includes(`p${n}`)) n += 1;
              onChange({
                ...content,
                pairs: [...content.pairs, { id: `p${n}`, left: '', right: '' }],
              });
            }}
          >
            <Plus aria-hidden />
            {t('addPair')}
          </Button>
        </fieldset>
      );
    case 'NUMERIC':
      return (
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t('value')}>
            {(props) => (
              <Input
                {...props}
                type="number"
                value={content.value}
                onChange={(event) =>
                  onChange({ ...content, value: Number(event.target.value) || 0 })
                }
              />
            )}
          </Field>
          <Field label={t('tolerance')}>
            {(props) => (
              <Input
                {...props}
                type="number"
                min={0}
                value={content.tolerance}
                onChange={(event) =>
                  onChange({ ...content, tolerance: Math.max(0, Number(event.target.value) || 0) })
                }
              />
            )}
          </Field>
          <Field label={t('unit')}>
            {(props) => (
              <Input
                {...props}
                value={content.unit ?? ''}
                maxLength={16}
                onChange={(event) => onChange({ ...content, unit: event.target.value || null })}
              />
            )}
          </Field>
        </div>
      );
    case 'FREE_TEXT':
      return (
        <Field label={t('accepted')} hint={t('acceptedHint')}>
          {(props) => (
            <Textarea
              {...props}
              rows={3}
              value={content.accepted.join('\n')}
              onChange={(event) =>
                onChange({ ...content, accepted: event.target.value.split('\n').slice(0, 10) })
              }
            />
          )}
        </Field>
      );
    case 'BUY':
      return <Callout tone="info">{t('buyReadOnly')}</Callout>;
  }
}

function MapSelect({
  maps,
  value,
  locale,
  onChange,
}: {
  maps: MapSummary[];
  value: string;
  locale: keyof Localized;
  onChange: (slug: string) => void;
}) {
  const t = useTranslations('academy.editor');
  return (
    <label className={cn('grid gap-1 text-sm text-fg-2')}>
      {t('map')}
      <NativeSelect value={value} onChange={(event) => onChange(event.target.value)}>
        {maps.some((map) => map.slug === value) ? null : <option value={value}>{value}</option>}
        {maps.map((map) => (
          <option key={map.slug} value={map.slug}>
            {map.name[locale]}
          </option>
        ))}
      </NativeSelect>
    </label>
  );
}
