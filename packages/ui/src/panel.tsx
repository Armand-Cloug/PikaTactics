import type { ComponentProps, ReactNode } from 'react';
import { cn } from './cn';

/** Surface de travail principale (cartes, sections). */
export function Panel({
  className,
  bevel,
  ...props
}: ComponentProps<'section'> & { bevel?: boolean }) {
  return (
    <section
      className={cn(
        'relative rounded-md border border-line bg-bg-2 shadow-panel',
        bevel && 'bevel-br rounded-none',
        className,
      )}
      {...props}
    />
  );
}

export function PanelHeader({
  title,
  eyebrow,
  actions,
  className,
  titleAs: Title = 'h2',
}: {
  title: ReactNode;
  eyebrow?: ReactNode;
  actions?: ReactNode;
  className?: string;
  titleAs?: 'h1' | 'h2' | 'h3';
}) {
  return (
    <header
      className={cn(
        'flex items-start justify-between gap-4 border-b border-line px-5 py-4',
        className,
      )}
    >
      <div className="min-w-0">
        {eyebrow ? <p className="eyebrow mb-1">{eyebrow}</p> : null}
        <Title className="truncate font-display text-xl font-bold uppercase tracking-wide text-fg">
          {title}
        </Title>
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export function PanelBody({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('px-5 py-4', className)} {...props} />;
}
