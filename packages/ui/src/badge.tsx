import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from './cn';

export const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 font-display text-[0.75rem] font-bold uppercase leading-none tracking-[0.08em] [&_svg]:size-3',
  {
    variants: {
      tone: {
        neutral: 'border-line-strong bg-raised text-fg-2',
        accent: 'border-accent/50 bg-accent/10 text-accent',
        ct: 'border-side-ct/50 bg-side-ct/10 text-blue-300',
        t: 'border-side-t/50 bg-side-t/10 text-amber-300',
        success: 'border-success/50 bg-success/10 text-green-300',
        danger: 'border-danger/50 bg-danger/10 text-red-300',
        violet: 'border-violet/50 bg-violet/10 text-violet-300',
      },
    },
    defaultVariants: { tone: 'neutral' },
  },
);

/** Étiquette courte. Le texte porte toujours l'information (jamais la couleur seule). */
export function Badge({
  className,
  tone,
  ...props
}: ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}

/** Marqueur de side CS2 : couleur + libellé T / CT. */
export function SideBadge({ side, className }: { side: 'T' | 'CT'; className?: string }) {
  return (
    <Badge tone={side === 'CT' ? 'ct' : 't'} className={className}>
      {side}
    </Badge>
  );
}
