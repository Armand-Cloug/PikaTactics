'use client';

import { QUIZ_THEMES } from '@pika-tactics/validation';
import {
  Badge,
  Button,
  Callout,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  NativeSelect,
  Panel,
  PanelBody,
  PanelHeader,
} from '@pika-tactics/ui';
import {
  Coins,
  Crosshair,
  History,
  ListChecks,
  MapPinned,
  Plus,
  RotateCcw,
  Scale,
  Sword,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, useTransition, type FormEvent, type ReactNode } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { Link, useRouter } from '@/i18n/navigation';
import { ApiClientError, apiFetch } from '@/lib/api-client';
import type {
  AcademyOverview,
  AcademyProgress,
  AttemptDetail,
  Localized,
  QuizDifficulty,
  QuizSummary,
  QuizTheme,
} from '@/lib/api-types';
import type { QuizSpace } from '@/lib/academy-server';

const DIFFICULTIES: readonly QuizDifficulty[] = ['EASY', 'MEDIUM', 'HARD'];
const COUNTS = [5, 10, 15, 20] as const;

type Generator =
  | { kind: 'callouts'; mapSlug: string }
  | { kind: 'economy' }
  | { kind: 'equipment' }
  | { kind: 'rules' }
  | { kind: 'lineups'; scope: { kind: 'personal' } | { kind: 'team'; slug: string } };

export function AcademyHome({
  overview,
  progress,
  spaces,
  focusReview,
}: {
  overview: AcademyOverview;
  progress: AcademyProgress;
  spaces: QuizSpace[];
  focusReview: boolean;
}) {
  const t = useTranslations('academy');
  const locale = useLocale() as keyof Localized;
  const router = useRouter();
  const toMessage = useErrorMessage();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [creating, setCreating] = useState(false);
  const { generators } = overview;
  const availableMaps = generators.maps.filter((map) => map.available);
  const lineupSpaces = generators.lineupSpaces.filter((space) => space.available);

  function start(body: object) {
    setError(null);
    startTransition(async () => {
      try {
        const attempt = await apiFetch<AttemptDetail>('/api/v1/academy/attempts', {
          method: 'POST',
          json: body,
        });
        router.push(`/academy/attempts/${attempt.id}`);
      } catch (caught) {
        if (caught instanceof ApiClientError && caught.status === 409) {
          setError(t('unavailable'));
          return;
        }
        setError(toMessage(caught));
      }
    });
  }

  const startGenerated = (generator: Generator, difficulty: QuizDifficulty, count: number) =>
    start({ mode: 'GENERATED', generator, difficulty, count });

  return (
    <div className="grid gap-6">
      {error ? (
        <Callout tone="danger" role="alert">
          {error}
        </Callout>
      ) : null}

      {overview.reviewCount > 0 ? (
        <Callout tone={focusReview ? 'warning' : 'info'}>
          <span className="flex flex-wrap items-center gap-3">
            <span>{t('review.text', { count: overview.reviewCount })}</span>
            <Button
              size="sm"
              variant="primary"
              loading={pending}
              onClick={() => start({ mode: 'REVIEW' })}
            >
              <RotateCcw aria-hidden />
              {t('review.start')}
            </Button>
          </span>
        </Callout>
      ) : null}

      <section aria-labelledby="generators-title" className="grid gap-3">
        <div>
          <h2
            id="generators-title"
            className="font-display text-2xl font-bold uppercase tracking-wide"
          >
            {t('generators.title')}
          </h2>
          <p className="text-sm text-fg-2">{t('generators.lead')}</p>
        </div>
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <li className="grid">
            <GeneratorCard
              icon={<MapPinned aria-hidden />}
              title={t('generators.callouts.title')}
              text={t('generators.callouts.text')}
              unavailable={availableMaps.length === 0 ? t('generators.callouts.none') : null}
              pending={pending}
              options={availableMaps.map((map) => ({
                value: map.slug,
                label: `${map.name[locale]} (${map.callouts})`,
              }))}
              optionsLabel={t('generators.map')}
              onStart={(option, difficulty, count) =>
                startGenerated({ kind: 'callouts', mapSlug: option ?? '' }, difficulty, count)
              }
            />
          </li>
          {(['economy', 'equipment', 'rules'] as const).map((kind) => (
            <li key={kind} className="grid">
              <GeneratorCard
                icon={
                  kind === 'economy' ? (
                    <Coins aria-hidden />
                  ) : kind === 'equipment' ? (
                    <Sword aria-hidden />
                  ) : (
                    <Scale aria-hidden />
                  )
                }
                title={t(`generators.${kind}.title`)}
                text={t(`generators.${kind}.text`)}
                meta={
                  generators.ruleSetVersion
                    ? t('generators.ruleSet', { version: generators.ruleSetVersion })
                    : null
                }
                unavailable={generators.ruleSetVersion ? null : t('generators.noRuleSet')}
                pending={pending}
                onStart={(_, difficulty, count) => startGenerated({ kind }, difficulty, count)}
              />
            </li>
          ))}
          <li className="grid">
            <GeneratorCard
              icon={<Crosshair aria-hidden />}
              title={t('generators.lineups.title')}
              text={t('generators.lineups.text')}
              unavailable={lineupSpaces.length === 0 ? t('generators.lineups.none') : null}
              pending={pending}
              options={lineupSpaces.map((space) => ({
                value: space.kind === 'team' ? `team:${space.slug ?? ''}` : 'personal',
                label: `${space.kind === 'team' ? space.name : t('personal')} (${space.lineups})`,
              }))}
              optionsLabel={t('generators.space')}
              onStart={(option, difficulty, count) =>
                startGenerated(
                  {
                    kind: 'lineups',
                    scope:
                      option && option.startsWith('team:')
                        ? { kind: 'team', slug: option.slice(5) }
                        : { kind: 'personal' },
                  },
                  difficulty,
                  count,
                )
              }
            />
          </li>
        </ul>
        <p className="text-xs text-fg-3">{t('generators.realData')}</p>
      </section>

      <section aria-labelledby="quizzes-title" className="grid gap-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2
              id="quizzes-title"
              className="font-display text-2xl font-bold uppercase tracking-wide"
            >
              {t('quizzes.title')}
            </h2>
            <p className="text-sm text-fg-2">{t('quizzes.lead')}</p>
          </div>
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus aria-hidden />
            {t('quizzes.create')}
          </Button>
        </div>
        {spaces.map((space) => (
          <Panel key={space.key}>
            <PanelHeader title={space.label ?? t('personal')} />
            <PanelBody>
              {space.quizzes.length === 0 ? (
                <p className="text-sm text-fg-2">{t('quizzes.empty')}</p>
              ) : (
                <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {space.quizzes.map((quiz) => (
                    <li key={quiz.id}>
                      <QuizItem quiz={quiz} />
                    </li>
                  ))}
                </ul>
              )}
            </PanelBody>
          </Panel>
        ))}
      </section>

      <section aria-labelledby="progress-title" className="grid gap-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2
              id="progress-title"
              className="font-display text-2xl font-bold uppercase tracking-wide"
            >
              {t('progress.title')}
            </h2>
            <p className="text-sm text-fg-2">{t('progress.lead', { days: progress.days })}</p>
          </div>
          <Button variant="ghost" asChild>
            <Link href="/academy/history">
              <History aria-hidden />
              {t('progress.history')}
            </Link>
          </Button>
        </div>
        <ProgressTable progress={progress} />
      </section>

      {creating ? <CreateQuizDialog spaces={spaces} onClose={() => setCreating(false)} /> : null}
    </div>
  );
}

function GeneratorCard({
  icon,
  title,
  text,
  meta,
  unavailable,
  options,
  optionsLabel,
  pending,
  onStart,
}: {
  icon: ReactNode;
  title: string;
  text: string;
  meta?: string | null;
  unavailable: string | null;
  options?: { value: string; label: string }[];
  optionsLabel?: string;
  pending: boolean;
  onStart: (option: string | null, difficulty: QuizDifficulty, count: number) => void;
}) {
  const t = useTranslations('academy');
  const [option, setOption] = useState(options?.[0]?.value ?? null);
  const [difficulty, setDifficulty] = useState<QuizDifficulty>('MEDIUM');
  const [count, setCount] = useState(10);
  return (
    <div className="flex flex-col gap-3 rounded-md border border-line bg-bg-2 p-4">
      <div className="flex items-center gap-2 text-accent [&_svg]:size-5">
        {icon}
        <h3 className="font-display text-lg font-bold uppercase tracking-wide text-fg">{title}</h3>
      </div>
      <p className="text-sm text-fg-2">{text}</p>
      {meta ? <p className="font-mono text-xs text-fg-3">{meta}</p> : null}
      {unavailable ? (
        <p className="mt-auto text-sm text-fg-3">{unavailable}</p>
      ) : (
        <div className="mt-auto grid gap-2">
          <div className="grid grid-cols-2 gap-2">
            {options && options.length > 0 ? (
              <label className="col-span-2 grid gap-1 text-xs text-fg-2">
                {optionsLabel}
                <NativeSelect
                  value={option ?? ''}
                  onChange={(event) => setOption(event.target.value)}
                  className="h-9"
                >
                  {options.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </NativeSelect>
              </label>
            ) : null}
            <label className="grid gap-1 text-xs text-fg-2">
              {t('difficulty.label')}
              <NativeSelect
                value={difficulty}
                onChange={(event) => setDifficulty(event.target.value as QuizDifficulty)}
                className="h-9"
              >
                {DIFFICULTIES.map((value) => (
                  <option key={value} value={value}>
                    {t(`difficulty.${value}`)}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label className="grid gap-1 text-xs text-fg-2">
              {t('generators.count')}
              <NativeSelect
                value={count}
                onChange={(event) => setCount(Number(event.target.value))}
                className="h-9"
              >
                {COUNTS.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </NativeSelect>
            </label>
          </div>
          <Button
            variant="primary"
            loading={pending}
            onClick={() => onStart(option, difficulty, count)}
          >
            {t('generators.start')}
          </Button>
        </div>
      )}
    </div>
  );
}

function QuizItem({ quiz }: { quiz: QuizSummary }) {
  const t = useTranslations('academy');
  return (
    <Link
      href={`/academy/quizzes/${quiz.id}`}
      className="flex h-full flex-col gap-1.5 rounded-md border border-line bg-bg p-3 transition-colors hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <span className="flex flex-wrap items-center gap-1.5">
        <Badge tone="accent">{t(`theme.${quiz.theme}`)}</Badge>
        <Badge>{t(`difficulty.${quiz.difficulty}`)}</Badge>
        {quiz.status === 'DRAFT' ? <Badge>{t('quizzes.draft')}</Badge> : null}
      </span>
      <span className="font-medium text-fg">{quiz.title}</span>
      <span className="flex items-center gap-1 text-xs text-fg-3">
        <ListChecks aria-hidden className="size-3.5" />
        {t('quizzes.questions', { count: quiz.questionCount })}
      </span>
    </Link>
  );
}

function ProgressTable({ progress }: { progress: AcademyProgress }) {
  const t = useTranslations('academy');
  const rows = progress.themes.filter((row) => row.attempts > 0);
  if (rows.length === 0) {
    return <EmptyState title={t('progress.emptyTitle')} description={t('progress.emptyText')} />;
  }
  return (
    <div className="overflow-x-auto rounded-md border border-line">
      <table className="w-full text-sm">
        <thead className="bg-bg-2 text-left text-xs uppercase tracking-wide text-fg-3">
          <tr>
            <th scope="col" className="px-3 py-2">
              {t('progress.theme')}
            </th>
            <th scope="col" className="px-3 py-2">
              {t('progress.attempts')}
            </th>
            <th scope="col" className="px-3 py-2">
              {t('progress.average')}
            </th>
            <th scope="col" className="px-3 py-2">
              {t('progress.recent')}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.theme} className="border-t border-line">
              <th scope="row" className="px-3 py-2 text-left font-medium text-fg">
                {t(`theme.${row.theme}`)}
              </th>
              <td className="px-3 py-2 font-mono">
                {t('progress.attemptsValue', { attempts: row.attempts, questions: row.questions })}
              </td>
              <td className="px-3 py-2 font-mono">
                {row.averagePercent === null ? '—' : `${row.averagePercent} %`}
              </td>
              <td className="px-3 py-2 font-mono">
                {row.recentPercent === null ? '—' : `${row.recentPercent} %`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="border-t border-line px-3 py-2 text-xs text-fg-3">{t('progress.note')}</p>
    </div>
  );
}

function CreateQuizDialog({ spaces, onClose }: { spaces: QuizSpace[]; onClose: () => void }) {
  const t = useTranslations('academy');
  const tc = useTranslations('common');
  const router = useRouter();
  const toMessage = useErrorMessage();
  const creatable = spaces.filter((space) => space.canCreate);
  const [space, setSpace] = useState(creatable[0]?.key ?? 'personal');
  const [title, setTitle] = useState('');
  const [theme, setTheme] = useState<QuizTheme>('CALLOUTS');
  const [difficulty, setDifficulty] = useState<QuizDifficulty>('MEDIUM');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    const target = creatable.find((item) => item.key === space);
    if (!target) return;
    setError(null);
    startTransition(async () => {
      try {
        const quiz = await apiFetch<QuizSummary>(target.url, {
          method: 'POST',
          json: { title: title.trim(), theme, difficulty },
        });
        router.push(`/academy/quizzes/${quiz.id}`);
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title={t('quizzes.create')}
        description={t('quizzes.createLead')}
        closeLabel={tc('close')}
      >
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <Field label={t('quizzes.space')}>
            {(props) => (
              <NativeSelect
                {...props}
                value={space}
                onChange={(event) => setSpace(event.target.value)}
              >
                {creatable.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label ?? t('personal')}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
          <Field label={t('quizzes.titleLabel')}>
            {(props) => (
              <Input
                {...props}
                value={title}
                maxLength={80}
                onChange={(event) => setTitle(event.target.value)}
              />
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('quizzes.theme')}>
              {(props) => (
                <NativeSelect
                  {...props}
                  value={theme}
                  onChange={(event) => setTheme(event.target.value as QuizTheme)}
                >
                  {QUIZ_THEMES.map((value) => (
                    <option key={value} value={value}>
                      {t(`theme.${value}`)}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
            <Field label={t('difficulty.label')}>
              {(props) => (
                <NativeSelect
                  {...props}
                  value={difficulty}
                  onChange={(event) => setDifficulty(event.target.value as QuizDifficulty)}
                >
                  {DIFFICULTIES.map((value) => (
                    <option key={value} value={value}>
                      {t(`difficulty.${value}`)}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
          </div>
          {error ? (
            <Callout tone="danger" role="alert">
              {error}
            </Callout>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {tc('cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={pending}
              disabled={title.trim().length < 2}
            >
              {t('quizzes.createSubmit')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
