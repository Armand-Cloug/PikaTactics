import { AlertTriangle, CircleCheck, Info, OctagonAlert } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from './cn';

export function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      aria-hidden
      className={cn(
        'animate-shimmer rounded-sm bg-[linear-gradient(90deg,var(--color-raised)_25%,var(--color-overlay)_50%,var(--color-raised)_75%)] bg-[length:200%_100%]',
        className,
      )}
      {...props}
    />
  );
}

/** État vide utile : explique la situation et propose l'action suivante. */
export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-start gap-3 rounded-md border border-dashed border-line-strong px-5 py-6',
        className,
      )}
    >
      {icon ? (
        <div className="grid size-10 place-items-center rounded-md border border-line bg-raised text-accent [&_svg]:size-5">
          {icon}
        </div>
      ) : null}
      <div>
        <p className="font-display text-lg font-bold uppercase tracking-wide text-fg">{title}</p>
        {description ? <p className="mt-1 max-w-prose text-sm text-fg-2">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

const calloutTones = {
  info: { icon: Info, classes: 'border-info/40 bg-info/5 text-sky-200' },
  warning: { icon: AlertTriangle, classes: 'border-accent/40 bg-accent/5 text-amber-200' },
  danger: { icon: OctagonAlert, classes: 'border-danger/40 bg-danger/5 text-red-200' },
  success: { icon: CircleCheck, classes: 'border-success/40 bg-success/5 text-green-200' },
} as const;

/** Message contextuel (information, avertissement, erreur, succès) avec icône. */
export function Callout({
  tone = 'info',
  title,
  children,
  className,
  role,
}: {
  tone?: keyof typeof calloutTones;
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
  role?: 'status' | 'alert';
}) {
  const { icon: Icon, classes } = calloutTones[tone];
  return (
    <div
      role={role}
      className={cn('flex gap-3 rounded-md border px-4 py-3 text-sm', classes, className)}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0 space-y-1">
        {title ? <p className="font-semibold text-fg">{title}</p> : null}
        {children ? <div className="text-fg-2">{children}</div> : null}
      </div>
    </div>
  );
}

/** Grand chiffre (scores, compteurs) en Barlow Condensed. */
export function Stat({
  label,
  value,
  hint,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('grid gap-1', className)}>
      <span className="font-display text-xs font-bold uppercase tracking-[0.14em] text-fg-2">
        {label}
      </span>
      <span className="font-display text-4xl font-extrabold leading-none text-fg tabular-nums">
        {value}
      </span>
      {hint ? <span className="text-xs text-fg-3">{hint}</span> : null}
    </div>
  );
}

export function Kbd({ className, ...props }: ComponentProps<'kbd'>) {
  return (
    <kbd
      className={cn(
        'rounded-xs border border-line-strong bg-raised px-1.5 py-0.5 font-mono text-[0.6875rem] text-fg-2',
        className,
      )}
      {...props}
    />
  );
}
