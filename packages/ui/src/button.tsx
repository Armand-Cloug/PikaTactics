import { cva, type VariantProps } from 'class-variance-authority';
import { LoaderCircle } from 'lucide-react';
import { Slot } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from './cn';

export const buttonVariants = cva(
  [
    'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap select-none',
    'font-display font-bold uppercase tracking-[0.08em] rounded-md border',
    'transition-[background-color,border-color,color,opacity] duration-150',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
    'disabled:pointer-events-none disabled:opacity-40 aria-disabled:pointer-events-none aria-disabled:opacity-40',
    '[&_svg]:size-4 [&_svg]:shrink-0',
  ],
  {
    variants: {
      variant: {
        primary:
          'border-accent bg-accent text-accent-fg hover:border-accent-hover hover:bg-accent-hover active:brightness-95',
        secondary: 'border-line-strong bg-raised text-fg hover:border-fg-3 hover:bg-overlay',
        ghost: 'border-transparent bg-transparent text-fg-2 hover:bg-raised hover:text-fg',
        outline: 'border-line-strong bg-transparent text-fg hover:border-accent hover:text-accent',
        danger: 'border-danger/60 bg-danger/10 text-red-300 hover:border-danger hover:bg-danger/20',
      },
      size: {
        sm: 'h-8 px-3 text-[0.8125rem]',
        md: 'h-10 px-4 text-[0.9375rem]',
        lg: 'h-12 px-6 text-base',
        icon: 'size-9 p-0 normal-case tracking-normal',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
);

export interface ButtonProps extends ComponentProps<'button'>, VariantProps<typeof buttonVariants> {
  /** Rend l'enfant (lien…) avec le style du bouton. */
  asChild?: boolean;
  /** Affiche un indicateur et désactive le bouton. */
  loading?: boolean;
}

export function Button({
  className,
  variant,
  size,
  asChild,
  loading,
  disabled,
  children,
  ...props
}: ButtonProps) {
  const Component = asChild ? Slot.Root : 'button';
  return (
    <Component
      className={cn(buttonVariants({ variant, size }), className)}
      disabled={asChild ? undefined : disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {asChild ? (
        children
      ) : (
        <>
          {loading ? <LoaderCircle className="animate-spin" aria-hidden /> : null}
          {children}
        </>
      )}
    </Component>
  );
}
