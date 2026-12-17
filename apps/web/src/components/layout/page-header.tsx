import type { ReactNode } from 'react';

/** En-tête de page : surtitre, titre condensé, description courte, actions. */
export function PageHeader({
  eyebrow,
  title,
  lead,
  actions,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  lead?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
      <div className="min-w-0 max-w-3xl">
        {eyebrow ? (
          <p className="eyebrow mb-2 flex items-center gap-2 before:h-0.5 before:w-5 before:bg-accent">
            {eyebrow}
          </p>
        ) : null}
        <h1 className="font-display text-3xl font-extrabold uppercase leading-none tracking-wide text-fg sm:text-4xl">
          {title}
        </h1>
        {lead ? <p className="mt-2 text-sm text-fg-2 sm:text-[0.9375rem]">{lead}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function PageContainer({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      {children}
    </div>
  );
}
