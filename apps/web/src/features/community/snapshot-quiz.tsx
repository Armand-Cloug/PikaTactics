'use client';

import type { QuizSnapshot } from '@pika-tactics/validation';
import { Badge, Button } from '@pika-tactics/ui';
import { Eye, EyeOff } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import type { MapDetail } from '@/lib/api-types';
import { MapTarget } from '../academy/map-target';

type Question = QuizSnapshot['questions'][number];

/**
 * Quiz publié : énoncés et réponses (masquées par défaut). Pour s'entraîner
 * avec correction, le dupliquer dans son espace puis le lancer depuis l'Academy.
 */
export function SnapshotQuiz({
  quiz,
  maps,
}: {
  quiz: QuizSnapshot;
  maps: Record<string, MapDetail>;
}) {
  const t = useTranslations('community.snapshot');
  const ta = useTranslations('academy');
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="accent">{ta(`theme.${quiz.theme}`)}</Badge>
        <Badge>{ta(`difficulty.${quiz.difficulty}`)}</Badge>
        <span className="text-sm text-fg-2">
          {ta('quizzes.questions', { count: quiz.questions.length })}
        </span>
      </div>
      {quiz.description ? <p className="text-fg-2">{quiz.description}</p> : null}
      <p className="text-xs text-fg-3">{t('quizHint')}</p>
      <ol className="grid gap-3">
        {quiz.questions.map((question, index) => (
          <li key={index}>
            <QuestionPreview question={question} index={index} maps={maps} />
          </li>
        ))}
      </ol>
    </div>
  );
}

function QuestionPreview({
  question,
  index,
  maps,
}: {
  question: Question;
  index: number;
  maps: Record<string, MapDetail>;
}) {
  const t = useTranslations('community.snapshot');
  const te = useTranslations('academy.editor');
  const format = useFormatter();
  const [shown, setShown] = useState(false);
  const content = question.content;
  const answer = (() => {
    switch (content.type) {
      case 'SINGLE':
      case 'CALLOUT':
        return content.choices.find((choice) => choice.id === content.correct)?.label ?? '';
      case 'MULTIPLE':
        return content.choices
          .filter((choice) => content.correct.includes(choice.id))
          .map((choice) => choice.label)
          .join(' · ');
      case 'MATCHING':
        return content.pairs.map((pair) => `${pair.left} → ${pair.right}`).join(' · ');
      case 'NUMERIC':
        return `${format.number(content.value)}${content.unit ? ` ${content.unit}` : ''}${content.tolerance ? ` ± ${format.number(content.tolerance)}` : ''}`;
      case 'FREE_TEXT':
        return content.accepted.join(' · ');
      default:
        return null;
    }
  })();
  const map = 'mapSlug' in content ? maps[content.mapSlug] : undefined;
  return (
    <article className="grid gap-2 rounded-md border border-line bg-bg-2 p-4">
      <p className="flex items-center gap-2 text-xs text-fg-3">
        <span className="font-mono text-accent">{index + 1}</span>
        <span className="eyebrow">{te(`types.${content.type}`)}</span>
      </p>
      <h3 className="font-medium text-fg">{question.prompt}</h3>
      {content.type === 'SINGLE' || content.type === 'MULTIPLE' ? (
        <ul className="grid gap-1 text-sm text-fg-2">
          {content.choices.map((choice) => (
            <li key={choice.id}>• {choice.label}</li>
          ))}
        </ul>
      ) : null}
      {(content.type === 'MAP_POINT' || content.type === 'CALLOUT') && map ? (
        <MapTarget
          map={map}
          floor={content.floor}
          marker={content.marker}
          picked={null}
          zones={shown && content.type === 'MAP_POINT' ? content.zones : undefined}
          label={question.prompt}
          className="w-full max-w-sm"
        />
      ) : null}
      <div>
        <Button size="sm" variant="ghost" aria-expanded={shown} onClick={() => setShown(!shown)}>
          {shown ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
          {shown ? t('hideAnswer') : t('showAnswer')}
        </Button>
      </div>
      {shown ? (
        <div className="grid gap-1 rounded-md border border-success/40 bg-success/5 p-3 text-sm">
          {answer ? <p className="text-fg">{answer}</p> : null}
          {content.type === 'MAP_POINT' ? <p className="text-fg-2">{t('zonesShown')}</p> : null}
          {question.explanation ? <p className="text-fg-2">{question.explanation}</p> : null}
        </div>
      ) : null}
    </article>
  );
}
