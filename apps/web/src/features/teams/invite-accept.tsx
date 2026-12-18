'use client';

import { Badge, Button, Callout } from '@pika-tactics/ui';
import { LogIn, UserPlus } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useState, useSyncExternalStore, useTransition } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { Link, useRouter } from '@/i18n/navigation';
import { ApiClientError, apiFetch } from '@/lib/api-client';
import type { InvitationPreview } from '@/lib/api-types';

const STORAGE_KEY = 'pika-invite';
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** Jeton : fragment d'URL, sinon conservé pour l'aller-retour par Steam. */
function readToken(): string | null {
  const fromHash = window.location.hash.slice(1);
  if (TOKEN.test(fromHash)) return fromHash;
  const stored = window.sessionStorage.getItem(STORAGE_KEY);
  return stored && TOKEN.test(stored) ? stored : null;
}

const subscribe = () => () => undefined;

type State =
  | { kind: 'loading' }
  | { kind: 'preview'; preview: InvitationPreview }
  | { kind: 'invalid' }
  | { kind: 'error'; message: string };

export function InviteAccept({
  authenticated,
  loginHref,
}: {
  authenticated: boolean;
  loginHref: string;
}) {
  const t = useTranslations('invite');
  const tr = useTranslations('teams.roles');
  const format = useFormatter();
  const router = useRouter();
  const toMessage = useErrorMessage();
  // undefined pendant le rendu serveur : le fragment n'existe que dans le navigateur.
  const token = useSyncExternalStore(subscribe, readToken, () => undefined);
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [joinError, setJoinError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Mémorise le jeton (retour de connexion Steam) puis le retire de la barre d'adresse.
  useEffect(() => {
    if (!token) return;
    window.sessionStorage.setItem(STORAGE_KEY, token);
    if (window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, [token]);

  useEffect(() => {
    if (!token || !authenticated) return;
    let stopped = false;
    apiFetch<InvitationPreview>('/api/v1/invitations/preview', {
      method: 'POST',
      json: { token },
    })
      .then((preview) => {
        if (!stopped) setState({ kind: 'preview', preview });
      })
      .catch((caught: unknown) => {
        if (stopped) return;
        if (caught instanceof ApiClientError && caught.status === 404) {
          // Jeton gardé pour l'onglet : le relire ici afficherait « lien incomplet ».
          setState({ kind: 'invalid' });
        } else {
          setState({ kind: 'error', message: toMessage(caught) });
        }
      });
    return () => {
      stopped = true;
    };
  }, [token, authenticated, toMessage]);

  function accept() {
    if (!token) return;
    setJoinError(null);
    startTransition(async () => {
      try {
        const result = await apiFetch<{ team: { slug: string } }>('/api/v1/invitations/accept', {
          method: 'POST',
          json: { token },
        });
        // Le jeton (désormais utilisé) reste dans l'onglet : l'effacer ici
        // afficherait « lien incomplet » avant la redirection.
        router.push(`/teams/${result.team.slug}`);
      } catch (caught) {
        setJoinError(toMessage(caught));
      }
    });
  }

  const heading = (
    <>
      <p className="eyebrow mb-2">{t('eyebrow')}</p>
      <h1 className="font-display text-4xl font-extrabold uppercase tracking-wide">{t('title')}</h1>
    </>
  );

  if (token === undefined) {
    return <div className="space-y-5">{heading}</div>;
  }
  if (token === null) {
    return (
      <div className="space-y-5">
        {heading}
        <Callout tone="warning">{t('missing')}</Callout>
      </div>
    );
  }
  if (!authenticated) {
    return (
      <div className="space-y-5">
        {heading}
        <p className="text-sm leading-relaxed text-fg-2">{t('loginFirst')}</p>
        <Button asChild variant="primary" size="lg" className="w-full">
          <a href={loginHref}>
            <LogIn aria-hidden />
            {t('login')}
          </a>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-5" aria-live="polite">
      {heading}
      {state.kind === 'loading' ? <p className="text-sm text-fg-2">{t('loading')}</p> : null}
      {state.kind === 'invalid' ? <Callout tone="danger">{t('invalid')}</Callout> : null}
      {state.kind === 'error' ? (
        <Callout tone="danger" role="alert">
          {state.message}
        </Callout>
      ) : null}
      {state.kind === 'preview' ? (
        <>
          <div className="rounded-md border border-line bg-bg-2 p-4">
            <p className="flex items-baseline gap-2">
              <span className="font-display text-2xl font-bold uppercase tracking-wide">
                {state.preview.team.name}
              </span>
              {state.preview.team.tag ? <Badge>{state.preview.team.tag}</Badge> : null}
            </p>
            <p className="mt-1 text-sm text-fg-2">
              {t('details', {
                role: tr(state.preview.role),
                count: state.preview.team.memberCount,
              })}
            </p>
            <p className="mt-1 text-xs text-fg-3">
              {t('expires', {
                date: format.dateTime(new Date(state.preview.expiresAt), {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }),
              })}
            </p>
          </div>
          {joinError ? (
            <Callout tone="danger" role="alert">
              {joinError}
            </Callout>
          ) : null}
          {state.preview.alreadyMember && state.preview.team.slug ? (
            <>
              <Callout tone="info">{t('alreadyMember')}</Callout>
              <Button asChild variant="secondary" className="w-full">
                <Link href={`/teams/${state.preview.team.slug}`}>{t('openTeam')}</Link>
              </Button>
            </>
          ) : (
            <Button
              variant="primary"
              size="lg"
              className="w-full"
              loading={pending}
              onClick={accept}
            >
              <UserPlus aria-hidden />
              {t('join')}
            </Button>
          )}
        </>
      ) : null}
    </div>
  );
}
