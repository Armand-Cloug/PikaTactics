'use client';

import {
  Badge,
  Button,
  Callout,
  Dialog,
  DialogContent,
  Field,
  Input,
  NativeSelect,
  Panel,
  PanelBody,
  PanelHeader,
  SideBadge,
  Textarea,
} from '@pika-tactics/ui';
import {
  BookPlus,
  Check,
  ClipboardCopy,
  Copy,
  ExternalLink,
  Layers2,
  Pencil,
  Star,
  Trash2,
  Upload,
  Undo2,
} from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useEffect, useState, useTransition, type FormEvent } from 'react';
import { useErrorMessage } from '@/hooks/use-error-message';
import { Link, useRouter } from '@/i18n/navigation';
import { apiFetch } from '@/lib/api-client';
import type {
  LineupDetail,
  LineupSummary,
  LineupVerification,
  Localized,
  MapDetail,
  MapFloor,
  PlaybookDetail,
  PlaybookSummary,
} from '@/lib/api-types';
import { ProvenanceNote } from '../community/provenance-note';
import { PublishButton } from '../community/publish-dialog';
import { GrenadeBadge, VerificationBadge } from './lineup-badges';
import { LineupMediaPanel } from './lineup-media';
import { effectiveVerification } from './lineup-meta';
import { LineupRadar } from './lineup-radar';

export interface DuplicateTarget {
  slug: string;
  name: string;
}

export function LineupView({
  lineup: initial,
  map,
  teams,
  created,
  canShare = false,
}: {
  lineup: LineupDetail;
  map: MapDetail;
  /** Équipes où l'utilisateur peut créer (destinations de duplication). */
  teams: DuplicateTarget[];
  created: boolean;
  /** Publication dans le Community Hub (vérifiée par l'API). */
  canShare?: boolean;
}) {
  const t = useTranslations('lineups');
  const tc = useTranslations('common');
  const locale = useLocale() as keyof Localized;
  const format = useFormatter();
  const router = useRouter();
  const toMessage = useErrorMessage();
  const [lineup, setLineup] = useState(initial);
  const [floor, setFloor] = useState<MapFloor>(initial.landing.floor);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [dialog, setDialog] = useState<'duplicate' | 'playbook' | 'delete' | null>(null);
  const [pending, startTransition] = useTransition();
  const { permissions } = lineup;

  function run(action: () => Promise<void>) {
    setError(null);
    startTransition(async () => {
      try {
        await action();
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  const toggleFavorite = () =>
    run(async () => {
      await apiFetch(`/api/v1/lineups/${lineup.id}/favorite`, {
        method: lineup.favorite ? 'DELETE' : 'PUT',
      });
      setLineup((current) => ({ ...current, favorite: !current.favorite }));
    });

  const setStatus = (status: 'DRAFT' | 'PUBLISHED') =>
    run(async () => {
      setLineup(
        await apiFetch<LineupDetail>(`/api/v1/lineups/${lineup.id}`, {
          method: 'PATCH',
          json: { status },
        }),
      );
    });

  const verify = (status: LineupVerification, note?: string) =>
    run(async () => {
      setLineup(
        await apiFetch<LineupDetail>(`/api/v1/lineups/${lineup.id}/verification`, {
          method: 'POST',
          json: { status, ...(note ? { note } : {}) },
        }),
      );
    });

  async function copySetpos() {
    if (!lineup.setpos) return;
    try {
      await navigator.clipboard.writeText(lineup.setpos);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  const videoHost = lineup.videoUrl ? new URL(lineup.videoUrl).hostname : null;
  const updated = format.dateTime(new Date(lineup.updatedAt), { dateStyle: 'medium' });

  return (
    <div className="space-y-5">
      {created ? <Callout tone="success">{t('createdHint')}</Callout> : null}
      <ProvenanceNote kind="LINEUP" targetId={lineup.id} />
      {error ? (
        <Callout tone="danger" role="alert">
          {error}
        </Callout>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <GrenadeBadge type={lineup.grenade} />
        {lineup.side === 'BOTH' ? (
          <Badge>{t('side.BOTH')}</Badge>
        ) : (
          <SideBadge side={lineup.side} />
        )}
        <VerificationBadge lineup={lineup} />
        <Badge tone={lineup.status === 'PUBLISHED' ? 'success' : 'neutral'}>
          {t(`status.${lineup.status}`)}
        </Badge>
        <Badge>{t(`difficulty.${lineup.difficulty}`)}</Badge>
        <span className="text-sm text-fg-2">
          {map.name[locale]} · {lineup.scope.type === 'team' ? lineup.scope.name : t('personal')}
        </span>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            aria-pressed={lineup.favorite}
            onClick={toggleFavorite}
            disabled={pending}
          >
            <Star aria-hidden className={lineup.favorite ? 'fill-accent text-accent' : ''} />
            {lineup.favorite ? t('actions.unfavorite') : t('actions.favorite')}
          </Button>
          {permissions.edit ? (
            <Button asChild size="sm" variant="primary">
              <Link href={`/utility/${lineup.id}/edit`}>
                <Pencil aria-hidden />
                {t('edit')}
              </Link>
            </Button>
          ) : null}
          {permissions.publish ? (
            lineup.status === 'DRAFT' ? (
              <Button size="sm" variant="outline" onClick={() => setStatus('PUBLISHED')}>
                <Upload aria-hidden />
                {t('actions.publish')}
              </Button>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => setStatus('DRAFT')}>
                <Undo2 aria-hidden />
                {t('actions.unpublish')}
              </Button>
            )
          ) : null}
          {canShare && (lineup.scope.type === 'personal' || lineup.status === 'PUBLISHED') ? (
            <PublishButton
              kind="LINEUP"
              sourceId={lineup.id}
              defaultTitle={lineup.title}
              defaultTags={lineup.tags}
              variant="ghost"
            />
          ) : null}
          <Button size="sm" variant="ghost" onClick={() => setDialog('playbook')}>
            <BookPlus aria-hidden />
            {t('actions.addToPlaybook')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setDialog('duplicate')}>
            <Copy aria-hidden />
            {t('actions.duplicate')}
          </Button>
          {permissions.delete ? (
            <Button size="sm" variant="ghost" onClick={() => setDialog('delete')}>
              <Trash2 aria-hidden />
              {t('actions.delete')}
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div className="space-y-3">
          {map.lower ? (
            <div role="group" aria-label={t('fields.floor')} className="flex items-center gap-1">
              <Layers2 aria-hidden className="size-4 text-fg-3" />
              {(['MAIN', 'LOWER'] as const).map((candidate) => (
                <Button
                  key={candidate}
                  size="sm"
                  variant={floor === candidate ? 'primary' : 'ghost'}
                  aria-pressed={floor === candidate}
                  onClick={() => setFloor(candidate)}
                >
                  {t(`fields.floors.${candidate}`)}
                </Button>
              ))}
            </div>
          ) : null}
          <LineupRadar
            map={map}
            grenade={lineup.grenade}
            throwPoint={lineup.throw}
            landing={lineup.landing}
            floor={floor}
            labels={{ throw: t('fields.throw'), landing: t('fields.landing') }}
            className="rounded-md border border-line"
          />
          <p className="text-xs text-fg-3">{t('trajectoryNote')}</p>
          {lineup.hasSetpos ? (
            <p className="text-xs text-fg-2">{t('details.setposSource')}</p>
          ) : null}
          <VerificationPanel lineup={lineup} onVerify={verify} pending={pending} />
        </div>

        <div className="space-y-4">
          {lineup.description ? <p className="text-fg-2">{lineup.description}</p> : null}
          <Panel>
            <PanelHeader title={t('details.howTo')} />
            <PanelBody className="grid gap-4 text-sm">
              <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[10rem_1fr]">
                <dt className="text-fg-3">{t('fields.movement')}</dt>
                <dd className="text-fg">{t(`movement.${lineup.movement}`)}</dd>
                <dt className="text-fg-3">{t('fields.click')}</dt>
                <dd className="text-fg">{t(`click.${lineup.click}`)}</dd>
                {lineup.throwSpot ? (
                  <>
                    <dt className="text-fg-3">{t('fields.throwSpot')}</dt>
                    <dd className="text-fg">{lineup.throwSpot}</dd>
                  </>
                ) : null}
                {lineup.aim ? (
                  <>
                    <dt className="text-fg-3">{t('fields.aim')}</dt>
                    <dd className="text-fg">{lineup.aim}</dd>
                  </>
                ) : null}
              </dl>
              {lineup.instructions ? (
                <div>
                  <h3 className="eyebrow mb-1">{t('fields.instructions')}</h3>
                  <p className="whitespace-pre-line text-fg">{lineup.instructions}</p>
                </div>
              ) : null}
              {lineup.setpos ? (
                <div>
                  <h3 className="eyebrow mb-1">{t('details.setpos')}</h3>
                  <div className="flex items-center gap-2">
                    <code className="min-w-0 flex-1 overflow-x-auto rounded-sm border border-line bg-bg px-2 py-1.5 font-mono text-xs text-fg">
                      {lineup.setpos}
                    </code>
                    <Button size="sm" variant="outline" onClick={() => void copySetpos()}>
                      {copied ? <Check aria-hidden /> : <ClipboardCopy aria-hidden />}
                      {copied ? t('details.copied') : t('details.copy')}
                    </Button>
                  </div>
                </div>
              ) : null}
              {lineup.videoUrl && videoHost ? (
                <div>
                  <h3 className="eyebrow mb-1">{t('details.video')}</h3>
                  <a
                    href={lineup.videoUrl}
                    target="_blank"
                    rel="noopener noreferrer nofollow ugc"
                    className="inline-flex items-center gap-1.5 text-accent underline-offset-4 hover:underline"
                  >
                    <ExternalLink aria-hidden className="size-4" />
                    {t('details.external', { host: videoHost })}
                  </a>
                </div>
              ) : null}
              {lineup.tags.length > 0 ? (
                <div className="flex flex-wrap gap-1">
                  {lineup.tags.map((tag) => (
                    <Badge key={tag} tone="violet">
                      {tag}
                    </Badge>
                  ))}
                </div>
              ) : null}
            </PanelBody>
          </Panel>

          <LineupMediaPanel lineupId={lineup.id} media={lineup.media} canEdit={permissions.edit} />

          <Panel>
            <PanelHeader title={t('details.usedIn')} />
            <PanelBody className="space-y-3 text-sm">
              {lineup.strategies.length === 0 ? (
                <p className="text-fg-2">{t('details.usedInEmpty')}</p>
              ) : (
                <ul className="grid gap-1">
                  {lineup.strategies.map((strategy) => (
                    <li key={strategy.id}>
                      <Link
                        href={`/board/${strategy.id}`}
                        className="text-accent underline-offset-4 hover:underline"
                      >
                        {strategy.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-fg-3">{t('details.usedInHint')}</p>
            </PanelBody>
          </Panel>

          <p className="text-xs text-fg-3">
            {lineup.author ? `${t('details.author', { name: lineup.author.name })} · ` : ''}
            {t('details.updated', { date: updated })}
            {lineup.updatedBy ? ` ${t('details.updatedBy', { name: lineup.updatedBy.name })}` : ''}
            {lineup.source ? (
              <>
                {' · '}
                {t('details.source')}{' '}
                <Link href={`/utility/${lineup.source.id}`} className="text-accent hover:underline">
                  {lineup.source.title}
                </Link>
              </>
            ) : null}
          </p>
        </div>
      </div>

      <Dialog
        open={dialog === 'duplicate'}
        onOpenChange={(open) => setDialog(open ? 'duplicate' : null)}
      >
        <DialogContent
          title={t('duplicateDialog.title')}
          description={t('duplicateDialog.description')}
          closeLabel={tc('close')}
        >
          <DuplicateForm lineup={lineup} teams={teams} />
        </DialogContent>
      </Dialog>
      <Dialog
        open={dialog === 'playbook'}
        onOpenChange={(open) => setDialog(open ? 'playbook' : null)}
      >
        <DialogContent
          title={t('playbookDialog.title')}
          description={t('playbookDialog.description')}
          closeLabel={tc('close')}
        >
          {dialog === 'playbook' ? (
            <AddToPlaybookForm lineup={lineup} onDone={() => setDialog(null)} />
          ) : null}
        </DialogContent>
      </Dialog>
      <Dialog open={dialog === 'delete'} onOpenChange={(open) => setDialog(open ? 'delete' : null)}>
        <DialogContent
          title={t('actions.delete')}
          description={t('actions.confirmDelete', { title: lineup.title })}
          closeLabel={tc('close')}
        >
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDialog(null)}>
              {tc('cancel')}
            </Button>
            <Button
              variant="danger"
              loading={pending}
              onClick={() =>
                run(async () => {
                  await apiFetch(`/api/v1/lineups/${lineup.id}`, { method: 'DELETE' });
                  router.push('/utility');
                  router.refresh();
                })
              }
            >
              <Trash2 aria-hidden />
              {tc('delete')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function VerificationPanel({
  lineup,
  onVerify,
  pending,
}: {
  lineup: LineupDetail;
  onVerify: (status: LineupVerification, note?: string) => void;
  pending: boolean;
}) {
  const t = useTranslations('lineups.verification');
  const format = useFormatter();
  const [note, setNote] = useState('');
  const state = effectiveVerification(lineup);
  const { verification } = lineup;
  const date = verification.at
    ? format.dateTime(new Date(verification.at), { dateStyle: 'medium' })
    : '';
  const name = verification.by?.name ?? '—';
  const explanation =
    state === 'OUTDATED'
      ? t('explain.OUTDATED', {
          version: verification.mapVersion,
          current: verification.currentMapVersion,
        })
      : state === 'VERIFIED'
        ? t('explain.VERIFIED', { date, name, version: verification.mapVersion })
        : state === 'BROKEN'
          ? t('explain.BROKEN', { date, name })
          : t('explain.UNVERIFIED');
  return (
    <Panel>
      <PanelHeader title={t('title')} actions={<VerificationBadge lineup={lineup} />} />
      <PanelBody className="space-y-3 text-sm">
        <p className="text-fg-2">{explanation}</p>
        {verification.note ? (
          <p className="text-fg-2">{t('note', { note: verification.note })}</p>
        ) : null}
        {lineup.permissions.verify ? (
          <div className="space-y-2">
            <Textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={200}
              rows={2}
              placeholder={t('notePlaceholder')}
              aria-label={t('notePlaceholder')}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="primary"
                disabled={pending}
                onClick={() => onVerify('VERIFIED', note.trim())}
              >
                <Check aria-hidden />
                {t('markVerified')}
              </Button>
              <Button
                size="sm"
                variant="danger"
                disabled={pending}
                onClick={() => onVerify('BROKEN', note.trim())}
              >
                {t('markBroken')}
              </Button>
              {verification.status !== 'UNVERIFIED' ? (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => onVerify('UNVERIFIED')}
                >
                  {t('markUnverified')}
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </PanelBody>
    </Panel>
  );
}

function DuplicateForm({ lineup, teams }: { lineup: LineupDetail; teams: DuplicateTarget[] }) {
  const t = useTranslations('lineups');
  const toMessage = useErrorMessage();
  const router = useRouter();
  const [title, setTitle] = useState(`${lineup.title} ${t('copySuffix')}`.slice(0, 80));
  const [target, setTarget] = useState('same');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      try {
        const copy = await apiFetch<LineupSummary>(`/api/v1/lineups/${lineup.id}/duplicate`, {
          method: 'POST',
          json: {
            title,
            ...(target === 'same'
              ? {}
              : target === 'personal'
                ? { target: { kind: 'personal' } }
                : { target: { kind: 'team', slug: target.slice(5) } }),
          },
        });
        router.push(`/utility/${copy.id}`);
      } catch (caught) {
        setError(toMessage(caught));
      }
    });
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <Field label={t('fields.title')}>
        {(field) => (
          <Input
            {...field}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            required
            minLength={2}
            maxLength={80}
          />
        )}
      </Field>
      <Field label={t('duplicateDialog.target')}>
        {(field) => (
          <NativeSelect
            {...field}
            value={target}
            onChange={(event) => setTarget(event.target.value)}
          >
            <option value="same">{t('duplicateDialog.same')}</option>
            {lineup.scope.type === 'team' ? (
              <option value="personal">{t('personal')}</option>
            ) : null}
            {teams
              .filter((team) => lineup.scope.type !== 'team' || team.slug !== lineup.scope.slug)
              .map((team) => (
                <option key={team.slug} value={`team:${team.slug}`}>
                  {team.name}
                </option>
              ))}
          </NativeSelect>
        )}
      </Field>
      {error ? (
        <Callout tone="danger" role="alert">
          {error}
        </Callout>
      ) : null}
      <div className="flex justify-end">
        <Button type="submit" variant="primary" loading={pending}>
          <Copy aria-hidden />
          {t('duplicateDialog.submit')}
        </Button>
      </div>
    </form>
  );
}

/** Playbooks modifiables de l'espace de la lineup (même espace exigé par l'API). */
function AddToPlaybookForm({ lineup, onDone }: { lineup: LineupDetail; onDone: () => void }) {
  const t = useTranslations('lineups.playbookDialog');
  const toMessage = useErrorMessage();
  const [playbooks, setPlaybooks] = useState<PlaybookSummary[] | null>(null);
  const [selected, setSelected] = useState('');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const listUrl =
    lineup.scope.type === 'team'
      ? `/api/v1/teams/${encodeURIComponent(lineup.scope.slug)}/playbooks`
      : '/api/v1/users/me/playbooks';

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ playbooks: PlaybookSummary[] }>(listUrl)
      .then((response) => {
        if (cancelled) return;
        const editable = response.playbooks.filter((playbook) => playbook.permissions.edit);
        setPlaybooks(editable);
        setSelected(editable[0]?.id ?? '');
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setPlaybooks([]);
        setMessage({ tone: 'danger', text: toMessage(caught) });
      });
    return () => {
      cancelled = true;
    };
  }, [listUrl, toMessage]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const playbook = playbooks?.find((candidate) => candidate.id === selected);
    if (!playbook) return;
    setMessage(null);
    startTransition(async () => {
      try {
        const detail = await apiFetch<PlaybookDetail>(`/api/v1/playbooks/${playbook.id}`);
        if (detail.lineups.some((item) => item.lineup.id === lineup.id)) {
          setMessage({ tone: 'danger', text: t('already') });
          return;
        }
        await apiFetch(`/api/v1/playbooks/${playbook.id}`, {
          method: 'PATCH',
          json: {
            lineups: [
              ...detail.lineups.map((item) => ({
                lineupId: item.lineup.id,
                ...(item.note ? { note: item.note } : {}),
              })),
              { lineupId: lineup.id, ...(note.trim() ? { note: note.trim() } : {}) },
            ],
          },
        });
        setMessage({ tone: 'success', text: t('added', { name: playbook.name }) });
        setTimeout(onDone, 900);
      } catch (caught) {
        setMessage({ tone: 'danger', text: toMessage(caught) });
      }
    });
  }

  if (playbooks === null) return <p className="text-sm text-fg-2">{t('loading')}</p>;
  if (playbooks.length === 0) {
    return (
      <>
        <p className="text-sm text-fg-2">{t('empty')}</p>
        {message ? <Callout tone={message.tone}>{message.text}</Callout> : null}
      </>
    );
  }
  return (
    <form onSubmit={submit} className="grid gap-4">
      <Field label={t('playbook')}>
        {(field) => (
          <NativeSelect
            {...field}
            value={selected}
            onChange={(event) => setSelected(event.target.value)}
          >
            {playbooks.map((playbook) => (
              <option key={playbook.id} value={playbook.id}>
                {playbook.name}
              </option>
            ))}
          </NativeSelect>
        )}
      </Field>
      <Field label={t('note')}>
        {(field) => (
          <Input
            {...field}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={200}
          />
        )}
      </Field>
      {message ? (
        <Callout tone={message.tone} role={message.tone === 'danger' ? 'alert' : 'status'}>
          {message.text}
        </Callout>
      ) : null}
      <div className="flex justify-end">
        <Button type="submit" variant="primary" loading={pending}>
          <BookPlus aria-hidden />
          {t('submit')}
        </Button>
      </div>
    </form>
  );
}
