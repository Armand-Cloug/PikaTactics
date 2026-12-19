'use client';

import { Button } from '@pika-tactics/ui';
import { Check, ClipboardCopy } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';

/** Lien à copier (lien de partage montré une seule fois). */
export function CopyLinkField({ url, hint }: { url: string; hint?: string }) {
  const t = useTranslations('community');
  const id = useId();
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-fg">
        {t('shareLink')}
      </label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          readOnly
          value={url}
          onFocus={(event) => event.currentTarget.select()}
          className="h-9 min-w-0 flex-1 rounded-md border border-line bg-bg px-2 font-mono text-xs text-fg"
        />
        <Button size="sm" variant="outline" onClick={() => void copy()}>
          {copied ? <Check aria-hidden /> : <ClipboardCopy aria-hidden />}
          {copied ? t('copied') : t('copy')}
        </Button>
      </div>
      {hint ? <p className="text-xs text-fg-3">{hint}</p> : null}
    </div>
  );
}
