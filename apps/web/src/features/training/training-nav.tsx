import { cn } from '@pika-tactics/ui';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';

export type TrainingSection = 'calendar' | 'objectives' | 'exercises' | 'progress';

const SECTIONS: { key: TrainingSection; href: string }[] = [
  { key: 'calendar', href: '/training' },
  { key: 'objectives', href: '/training/objectives' },
  { key: 'exercises', href: '/training/exercises' },
  { key: 'progress', href: '/training/progress' },
];

/** Sous-navigation du Training Center (l'équipe choisie est conservée). */
export async function TrainingNav({
  current,
  team,
}: {
  current: TrainingSection;
  team: string | null;
}) {
  const t = await getTranslations('training.nav');
  return (
    <nav aria-label={t('label')} className="-mx-1 overflow-x-auto">
      <ul className="flex min-w-max gap-1 border-b border-line px-1">
        {SECTIONS.map((section) => {
          const active = section.key === current;
          const href =
            team && section.key !== 'calendar' ? `${section.href}?team=${team}` : section.href;
          return (
            <li key={section.key}>
              <Link
                href={href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  '-mb-px inline-flex min-h-11 items-center border-b-2 px-3 font-display text-sm font-bold uppercase tracking-wider transition-colors',
                  'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent',
                  active ? 'border-accent text-fg' : 'border-transparent text-fg-2 hover:text-fg',
                )}
              >
                {t(section.key)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Sélecteur d'équipe par liens (`?team=`), pour les pages par équipe. */
export async function TeamSwitcher({
  teams,
  current,
  hrefFor,
  allLabel,
}: {
  teams: { slug: string; name: string }[];
  current: string | null;
  hrefFor: (slug: string | null) => string;
  allLabel?: string;
}) {
  const t = await getTranslations('events');
  if (teams.length < 2 && !allLabel) return null;
  const options = [
    ...(allLabel ? [{ slug: null as string | null, name: allLabel }] : []),
    ...teams.map((team) => ({ slug: team.slug as string | null, name: team.name })),
  ];
  return (
    <nav aria-label={t('teamFilter')}>
      <ul className="flex flex-wrap gap-1.5">
        {options.map((option) => {
          const active = option.slug === current;
          return (
            <li key={option.slug ?? 'all'}>
              <Link
                href={hrefFor(option.slug)}
                aria-current={active ? 'true' : undefined}
                className={cn(
                  'inline-flex min-h-9 items-center rounded-md border px-3 text-sm transition-colors',
                  'focus-visible:outline-2 focus-visible:outline-accent',
                  active
                    ? 'border-accent bg-accent/10 text-fg'
                    : 'border-line-strong text-fg-2 hover:bg-raised hover:text-fg',
                )}
              >
                {option.name}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
