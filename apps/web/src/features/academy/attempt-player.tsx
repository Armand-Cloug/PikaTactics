'use client';

import type { AnswerContent } from '@pika-tactics/validation';
import { Button, Callout, Stat, cn } from '@pika-tactics/ui';
import { ArrowRight, Flag, RotateCcw } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { Link, useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type { AnswerResult, AttemptDetail, AttemptSummary, MapDetail } from '@/lib/api-types';
import { QuestionCard } from './question-card';

/** Déroulé d'une tentative : une question à la fois, correction immédiate, bilan. */
export function AttemptPlayer({
  attempt: initial,
  maps,
}: {
  attempt: AttemptDetail;
  maps: Record<string, MapDetail>;
}) {
  const t = useTranslations('academy.player');
  const format = useFormatter();
  const router = useRouter();
  const toMessage = useErrorMessage();
  const [attempt, setAttempt] = useState(initial);
  const firstOpen = initial.questions.findIndex((question) => question.result === null);
  const [current, setCurrent] = useState(firstOpen === -1 ? 0 : firstOpen);
  const [showSummary, setShowSummary] = useState(initial.completedAt !== null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const question = attempt.questions[current];
  const percent = attempt.questionCount
    ? Math.round((attempt.score / attempt.questionCount) * 100)
    : 0;

  function answer(position: number, content: AnswerContent) {
    setError(null);
    startTransition(async () => {
      try {
        const response = await apiFetch<AnswerResult & { attempt: AttemptSummary }>(
          `/api/v1/academy/attempts/${attempt.id}/answers`,
          { method: 'POST', json: { position, answer: content } },
        );
        const { attempt: summary, ...result } = response;
        setAttempt((previous) => ({
          ...previous,
          ...summary,
          questions: previous.questions.map((item) =>
            item.position === position ? { ...item, result: { ...result, answer: content } } : item,
          ),
        }));
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  function finish() {
    startTransition(async () => {
      try {
        const summary = await apiFetch<AttemptSummary>(
          `/api/v1/academy/attempts/${attempt.id}/finish`,
          {
            method: 'POST',
          },
        );
        setAttempt((previous) => ({ ...previous, ...summary }));
        setShowSummary(true);
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  function restart() {
    const body =
      attempt.mode === 'QUIZ' && attempt.quizId
        ? { mode: 'QUIZ', quizId: attempt.quizId }
        : attempt.mode === 'GENERATED' && attempt.generator
          ? {
              mode: 'GENERATED',
              generator: attempt.generator,
              difficulty: attempt.difficulty,
              count: attempt.questionCount,
            }
          : { mode: 'REVIEW' };
    startTransition(async () => {
      try {
        const next = await apiFetch<AttemptDetail>('/api/v1/academy/attempts', {
          method: 'POST',
          json: body,
        });
        router.push(`/academy/attempts/${next.id}`);
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  const nextOpen = attempt.questions.findIndex(
    (item, index) => index > current && item.result === null,
  );
  const anyOpen = attempt.questions.some((item) => item.result === null);

  return (
    <div className="grid gap-5">
      <div className="grid gap-2">
        <div className="flex items-center justify-between gap-2 text-xs text-fg-2">
          <span className="font-mono">
            {t('progress', { answered: attempt.answeredCount, total: attempt.questionCount })}
          </span>
          <span className="font-mono">
            {t('score', {
              score: format.number(attempt.score, { maximumFractionDigits: 2 }),
              total: attempt.questionCount,
            })}
          </span>
        </div>
        <div
          className="h-1.5 overflow-hidden rounded-full bg-raised"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={attempt.questionCount}
          aria-valuenow={attempt.answeredCount}
          aria-label={t('progressLabel')}
        >
          <div
            className="h-full bg-accent transition-[width] motion-reduce:transition-none"
            style={{
              width: `${(attempt.answeredCount / Math.max(1, attempt.questionCount)) * 100}%`,
            }}
          />
        </div>
        <ol className="flex flex-wrap gap-1" aria-label={t('questions')}>
          {attempt.questions.map((item, index) => (
            <li key={item.position}>
              <button
                type="button"
                onClick={() => {
                  setShowSummary(false);
                  setCurrent(index);
                }}
                aria-current={!showSummary && index === current ? 'step' : undefined}
                aria-label={t('goTo', {
                  number: index + 1,
                  state: item.result
                    ? item.result.correct
                      ? t('stateCorrect')
                      : t('stateWrong')
                    : t('stateOpen'),
                })}
                className={cn(
                  'size-7 rounded-sm border font-mono text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                  item.result
                    ? item.result.correct
                      ? 'border-success/60 bg-success/15 text-green-200'
                      : 'border-danger/60 bg-danger/15 text-red-200'
                    : 'border-line bg-bg-2 text-fg-2',
                  !showSummary && index === current ? 'ring-2 ring-accent' : '',
                )}
              >
                {index + 1}
              </button>
            </li>
          ))}
        </ol>
      </div>

      {error ? (
        <Callout tone="danger" role="alert">
          {error}
        </Callout>
      ) : null}

      {showSummary ? (
        <section
          aria-labelledby="summary-title"
          className="grid gap-4 rounded-md border border-line bg-bg-2 p-5"
        >
          <h2
            id="summary-title"
            className="font-display text-2xl font-bold uppercase tracking-wide"
          >
            {t('summaryTitle')}
          </h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat
              label={t('summaryScore')}
              value={`${format.number(attempt.score, { maximumFractionDigits: 2 })} / ${attempt.questionCount}`}
            />
            <Stat label={t('summaryPercent')} value={`${percent} %`} />
            <Stat
              label={t('summaryCorrect')}
              value={`${attempt.correctCount} / ${attempt.answeredCount}`}
            />
          </div>
          {attempt.answeredCount < attempt.questionCount ? (
            <p className="text-sm text-fg-2">
              {t('unanswered', { count: attempt.questionCount - attempt.answeredCount })}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {attempt.mode !== 'REVIEW' ? (
              <Button variant="primary" onClick={restart} loading={pending}>
                <RotateCcw aria-hidden />
                {t('again')}
              </Button>
            ) : null}
            {attempt.correctCount < attempt.answeredCount ? (
              <Button variant="outline" asChild>
                <Link href="/academy?review=1">{t('reviewMistakes')}</Link>
              </Button>
            ) : null}
            <Button variant="ghost" asChild>
              <Link href="/academy">{t('backToAcademy')}</Link>
            </Button>
          </div>
        </section>
      ) : question ? (
        <section className="rounded-md border border-line bg-bg-2 p-5">
          <QuestionCard
            key={question.position}
            question={question}
            maps={maps}
            result={question.result}
            pending={pending}
            index={current}
            total={attempt.questionCount}
            onSubmit={(content) => answer(question.position, content)}
          />
          {question.result ? (
            <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-line pt-4">
              {nextOpen !== -1 ? (
                <Button variant="primary" onClick={() => setCurrent(nextOpen)}>
                  {t('next')}
                  <ArrowRight aria-hidden />
                </Button>
              ) : anyOpen ? (
                <Button
                  variant="primary"
                  onClick={() =>
                    setCurrent(attempt.questions.findIndex((item) => item.result === null))
                  }
                >
                  {t('nextOpen')}
                  <ArrowRight aria-hidden />
                </Button>
              ) : (
                <Button variant="primary" onClick={() => setShowSummary(true)}>
                  <Flag aria-hidden />
                  {t('seeSummary')}
                </Button>
              )}
            </div>
          ) : null}
        </section>
      ) : null}

      {!showSummary && anyOpen && !attempt.completedAt ? (
        <div className="flex justify-end">
          <Button variant="ghost" size="sm" onClick={finish} disabled={pending}>
            {t('finishNow')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
