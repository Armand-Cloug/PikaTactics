'use client';

import {
  Badge,
  Button,
  Callout,
  Dialog,
  DialogContent,
  Panel,
  PanelBody,
  PanelHeader,
} from '@pika-tactics/ui';
import { Play, Trash2 } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { Link, useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type {
  AttemptDetail,
  MapDetail,
  MapSummary,
  QuizDetail,
  QuizResults,
} from '@/lib/api-types';
import { PublishButton } from '../community/publish-dialog';
import { ProvenanceNote } from '../community/provenance-note';
import { QuizEditor } from './quiz-editor';

export function QuizView({
  quiz: initial,
  results,
  maps,
  mapDetails,
  strategies,
}: {
  quiz: QuizDetail;
  results: QuizResults | null;
  maps: MapSummary[];
  mapDetails: Record<string, MapDetail>;
  strategies: { id: string; title: string }[];
}) {
  const t = useTranslations('academy.quiz');
  const ta = useTranslations('academy');
  const tc = useTranslations('common');
  const format = useFormatter();
  const router = useRouter();
  const toMessage = useErrorMessage();
  const [quiz, setQuiz] = useState(initial);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function run(action: () => Promise<void>) {
    setError(null);
    startTransition(async () => {
      try {
        await action();
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  const start = () =>
    run(async () => {
      const attempt = await apiFetch<AttemptDetail>('/api/v1/academy/attempts', {
        method: 'POST',
        json: { mode: 'QUIZ', quizId: quiz.id },
      });
      router.push(`/academy/attempts/${attempt.id}`);
    });

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="accent">{ta(`theme.${quiz.theme}`)}</Badge>
        <Badge>{ta(`difficulty.${quiz.difficulty}`)}</Badge>
        <Badge tone={quiz.status === 'PUBLISHED' ? 'success' : 'neutral'}>
          {t(`status.${quiz.status}`)}
        </Badge>
        <span className="text-sm text-fg-2">
          {quiz.scope.type === 'team' ? quiz.scope.name : ta('personal')} ·{' '}
          {ta('quizzes.questions', { count: quiz.questionCount })}
        </span>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button
            variant="primary"
            onClick={start}
            loading={pending}
            disabled={quiz.questionCount === 0}
          >
            <Play aria-hidden />
            {t('start')}
          </Button>
          {quiz.permissions.share ? (
            quiz.publicationId ? (
              <Button variant="outline" size="md" asChild>
                <Link href={`/community/p/${quiz.publicationId}`}>{t('viewPublication')}</Link>
              </Button>
            ) : (
              <PublishButton kind="QUIZ" sourceId={quiz.id} defaultTitle={quiz.title} size="md" />
            )
          ) : null}
          {quiz.permissions.delete ? (
            <Button variant="ghost" onClick={() => setConfirmDelete(true)}>
              <Trash2 aria-hidden />
              {tc('delete')}
            </Button>
          ) : null}
        </div>
      </div>
      <ProvenanceNote kind="QUIZ" targetId={quiz.id} />
      {quiz.description ? <p className="text-fg-2">{quiz.description}</p> : null}
      {error ? (
        <Callout tone="danger" role="alert">
          {error}
        </Callout>
      ) : null}

      {quiz.myAttempts.length > 0 ? (
        <Panel>
          <PanelHeader title={t('myAttempts')} />
          <PanelBody>
            <ul className="grid gap-1 text-sm">
              {quiz.myAttempts.map((attempt) => (
                <li key={attempt.id} className="flex items-center gap-3">
                  <Link
                    href={`/academy/attempts/${attempt.id}`}
                    className="text-accent hover:underline"
                  >
                    {attempt.completedAt
                      ? format.dateTime(new Date(attempt.completedAt), {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })
                      : t('inProgress')}
                  </Link>
                  <span className="font-mono text-fg-2">
                    {format.number(attempt.score, { maximumFractionDigits: 2 })} /{' '}
                    {attempt.questionCount}
                  </span>
                </li>
              ))}
            </ul>
          </PanelBody>
        </Panel>
      ) : null}

      {results ? (
        <Panel>
          <PanelHeader title={t('results')} />
          <PanelBody className="grid gap-2">
            <p className="text-xs text-fg-3">{t('resultsHint')}</p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-fg-3">
                  <tr>
                    <th scope="col" className="py-1.5 pr-3">
                      {t('member')}
                    </th>
                    <th scope="col" className="py-1.5 pr-3">
                      {t('attempts')}
                    </th>
                    <th scope="col" className="py-1.5 pr-3">
                      {t('best')}
                    </th>
                    <th scope="col" className="py-1.5 pr-3">
                      {t('last')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {results.members.map((row) => (
                    <tr key={row.member.id} className="border-t border-line">
                      <th scope="row" className="py-1.5 pr-3 text-left font-medium text-fg">
                        {row.member.name}
                      </th>
                      <td className="py-1.5 pr-3 font-mono">{row.attempts}</td>
                      <td className="py-1.5 pr-3 font-mono">
                        {row.bestScore === null
                          ? '—'
                          : `${format.number(row.bestScore, { maximumFractionDigits: 2 })} / ${results.questionCount}`}
                      </td>
                      <td className="py-1.5 pr-3 font-mono">
                        {row.lastScore === null
                          ? '—'
                          : `${format.number(row.lastScore, { maximumFractionDigits: 2 })} / ${results.questionCount}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </PanelBody>
        </Panel>
      ) : null}

      {quiz.permissions.edit ? (
        <section aria-labelledby="editor-title" className="grid gap-3">
          <h2 id="editor-title" className="font-display text-2xl font-bold uppercase tracking-wide">
            {t('editor')}
          </h2>
          <QuizEditor
            quiz={quiz}
            maps={maps}
            mapDetails={mapDetails}
            strategies={strategies}
            onSaved={(updated) => {
              setQuiz(updated);
              router.refresh();
            }}
          />
        </section>
      ) : null}

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent
          title={tc('delete')}
          description={t('confirmDelete', { title: quiz.title })}
          closeLabel={tc('close')}
        >
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              {tc('cancel')}
            </Button>
            <Button
              variant="danger"
              loading={pending}
              onClick={() =>
                run(async () => {
                  await apiFetch(`/api/v1/quizzes/${quiz.id}`, { method: 'DELETE' });
                  router.push('/academy');
                  router.refresh();
                })
              }
            >
              <Trash2 aria-hidden />
              {tc('delete')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
