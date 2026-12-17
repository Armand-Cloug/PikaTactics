import { cn } from '@pika-tactics/ui';

/** Marque Pika Tactics : bloc ambre biseauté + logotype condensé. */
export function Brand({ compact, className }: { compact?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <span
        aria-hidden
        className="grid h-8 w-9 place-items-center bg-accent font-display text-[1.05rem] font-extrabold leading-none tracking-wide text-accent-fg [clip-path:polygon(0_0,100%_0,100%_72%,82%_100%,0_100%)]"
      >
        PT
      </span>
      {compact ? (
        <span className="sr-only">Pika Tactics</span>
      ) : (
        <span className="flex flex-col leading-none">
          <span className="font-display text-lg font-extrabold uppercase tracking-[0.18em] text-fg">
            Pika
          </span>
          <span className="font-display text-[0.7rem] font-bold uppercase tracking-[0.42em] text-fg-2">
            Tactics
          </span>
        </span>
      )}
    </span>
  );
}
