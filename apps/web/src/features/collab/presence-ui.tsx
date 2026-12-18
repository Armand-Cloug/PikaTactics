'use client';

import { Tooltip, cn } from '@pika-tactics/ui';
import { useFormatter, useTranslations } from 'next-intl';
import { useBoard, type Peer } from '../board/store';

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters =
    parts.length > 1 ? `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}` : name.slice(0, 2);
  return letters.toUpperCase();
}

/** Un participant par utilisateur (plusieurs onglets possibles). */
export function uniquePeers(peers: Peer[]): Peer[] {
  const seen = new Map<string, Peer>();
  for (const peer of peers) {
    const known = seen.get(peer.user.id);
    // Un onglet en édition l'emporte sur un onglet en Briefing.
    if (!known || (known.mode === 'briefing' && peer.mode === 'edit')) seen.set(peer.user.id, peer);
  }
  return [...seen.values()];
}

export function PeerAvatar({ peer, className }: { peer: Peer; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid size-7 place-items-center rounded-full border-2 bg-bg font-mono text-[10px] font-semibold text-fg',
        className,
      )}
      style={{ borderColor: peer.user.color }}
    >
      {initials(peer.user.name)}
    </span>
  );
}

/** Autres participants connectés au document. */
export function PeersBar({ max = 4 }: { max?: number }) {
  const t = useTranslations('board.collab');
  const peers = uniquePeers(useBoard((state) => state.peers));
  if (peers.length === 0) return null;
  const shown = peers.slice(0, max);
  const label = t('peers', { count: peers.length });
  return (
    <div role="group" aria-label={label} className="flex items-center">
      <ul className="flex -space-x-2">
        {shown.map((peer) => (
          <li key={peer.user.id}>
            <Tooltip
              side="bottom"
              content={
                peer.mode === 'briefing'
                  ? t('peerBriefing', { name: peer.user.name })
                  : peer.user.name
              }
            >
              <span
                tabIndex={0}
                className="block rounded-full focus-visible:outline-2 focus-visible:outline-accent"
              >
                <PeerAvatar peer={peer} />
                <span className="sr-only">{peer.user.name}</span>
              </span>
            </Tooltip>
          </li>
        ))}
      </ul>
      {peers.length > shown.length ? (
        <span className="ml-1 font-mono text-xs text-fg-2">+{peers.length - shown.length}</span>
      ) : null}
    </div>
  );
}

/**
 * Unique zone de statut de l'éditeur : problème de connexion d'abord, sinon
 * état d'enregistrement (modifications non enregistrées, heure).
 */
export function ConnectionStatus() {
  const t = useTranslations('board');
  const format = useFormatter();
  const connection = useBoard((state) => state.connection);
  const synced = useBoard((state) => state.synced);
  const pending = useBoard((state) => state.pending);
  const lastStoredAt = useBoard((state) => state.lastStoredAt);
  const canEdit = useBoard((state) => state.canEdit);

  let text: string | null;
  let tone: 'muted' | 'accent' | 'danger' = 'muted';
  if (connection === 'denied') {
    text = t('collab.denied');
    tone = 'danger';
  } else if (connection === 'stale') {
    text = t('collab.stale');
  } else if (!synced) {
    text = t('collab.connecting');
  } else if (connection === 'offline') {
    text = pending ? t('collab.offlinePending') : t('collab.offline');
    tone = 'danger';
  } else if (!canEdit) {
    text = null;
  } else if (pending) {
    text = t('unsaved');
    tone = 'accent';
  } else if (lastStoredAt) {
    text = t('savedAt', { time: format.dateTime(new Date(lastStoredAt), { timeStyle: 'short' }) });
  } else {
    text = t('allSaved');
  }
  if (!text) return null;
  return (
    <span
      role="status"
      className={cn(
        'font-mono text-xs',
        tone === 'accent' && 'text-accent',
        tone === 'danger' && 'text-danger',
        tone === 'muted' && 'text-fg-3',
      )}
    >
      {text}
    </span>
  );
}
