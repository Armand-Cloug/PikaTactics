'use client';

import { History } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Link } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type { Provenance, PublicationKind } from '@/lib/api-types';

/** Provenance d'une copie issue de la communauté (titre, version, auteur si toujours public). */
export function ProvenanceNote({ kind, targetId }: { kind: PublicationKind; targetId: string }) {
  const t = useTranslations('community.provenance');
  const format = useFormatter();
  const [provenance, setProvenance] = useState<Provenance | null>(null);
  useEffect(() => {
    let active = true;
    apiFetch<{ provenance: Provenance | null }>(
      `/api/v1/community/provenance?kind=${kind}&targetId=${encodeURIComponent(targetId)}`,
    )
      .then((result) => {
        if (active) setProvenance(result.provenance);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [kind, targetId]);
  if (!provenance) return null;
  const date = format.dateTime(new Date(provenance.copiedAt), { dateStyle: 'medium' });
  return (
    <p className="flex flex-wrap items-center gap-1.5 text-xs text-fg-2">
      <History aria-hidden className="size-3.5 text-fg-3" />
      {provenance.available && provenance.publicationId ? (
        <>
          {t('copiedFrom')}{' '}
          <Link
            href={`/community/p/${provenance.publicationId}`}
            className="text-accent hover:underline"
          >
            {provenance.title}
          </Link>
          {provenance.author ? ` · ${provenance.author.name}` : ''}
          {` · ${t('version', { version: provenance.version })} · ${date}`}
        </>
      ) : (
        t('copiedUnavailable', { title: provenance.title, version: provenance.version, date })
      )}
    </p>
  );
}
