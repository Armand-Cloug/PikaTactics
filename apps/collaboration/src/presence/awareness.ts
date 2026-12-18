/**
 * Présence (awareness Yjs) : chaque client publie son curseur, sa sélection,
 * la phase affichée… L'identité affichée n'est jamais celle que le client
 * prétend : le serveur remplace `user` par l'utilisateur authentifié de la
 * connexion et ne garde que des champs connus et bornés.
 */

export interface PresenceIdentity {
  id: string;
  name: string;
  color: string;
}

export interface PresenceContext {
  user: PresenceIdentity;
  mode: 'edit' | 'briefing';
  /** Peut présenter (piloter le Briefing des autres) : droit de modification. */
  canPresent: boolean;
}

const PALETTE = [
  '#38bdf8',
  '#f472b6',
  '#a3e635',
  '#c084fc',
  '#fb923c',
  '#2dd4bf',
  '#e879f9',
  '#f87171',
] as const;

/** Couleur stable d'un utilisateur (même couleur sur tous les écrans). */
export function colorFor(userId: string): string {
  let hash = 0;
  for (const char of userId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return PALETTE[hash % PALETTE.length] ?? PALETTE[0];
}

const ID = /^[A-Za-z0-9_-]{1,32}$/;
const BOARD_SIZE = 1024;

function coordinate(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= BOARD_SIZE
    ? Math.round(value * 10) / 10
    : null;
}

function integer(value: unknown, max: number): number | null {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= max
    ? (value as number)
    : null;
}

function identifier(value: unknown): string | null {
  return typeof value === 'string' && ID.test(value) ? value : null;
}

function level(value: unknown): 'main' | 'lower' {
  return value === 'lower' ? 'lower' : 'main';
}

function view(value: unknown) {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;
  const phase = integer(raw.phase, 64);
  if (phase === null) return null;
  return { phase, branch: identifier(raw.branch), level: level(raw.level) };
}

/** État de présence nettoyé ; null = état vide (client qui se retire). */
export function sanitizePresence(
  raw: Record<string, unknown> | null | undefined,
  context: PresenceContext,
): Record<string, unknown> | null {
  if (!raw || Object.keys(raw).length === 0) return null;
  const state: Record<string, unknown> = { user: context.user, mode: context.mode };

  const shown = view(raw.view);
  if (shown) state.view = shown;

  if (typeof raw.cursor === 'object' && raw.cursor !== null) {
    const cursor = raw.cursor as Record<string, unknown>;
    const x = coordinate(cursor.x);
    const y = coordinate(cursor.y);
    if (x !== null && y !== null) state.cursor = { x, y, level: level(cursor.level) };
  }

  if (Array.isArray(raw.selection)) {
    state.selection = raw.selection
      .slice(0, 100)
      .map(identifier)
      .filter((id): id is string => id !== null);
  }

  // Présentateur du Briefing : réservé aux rôles qui peuvent modifier.
  if (context.canPresent && typeof raw.presenting === 'object' && raw.presenting !== null) {
    const presenting = raw.presenting as Record<string, unknown>;
    const target = view(presenting);
    const since = integer(presenting.since, Number.MAX_SAFE_INTEGER);
    if (target && since !== null) {
      state.presenting = {
        ...target,
        since,
        playing: presenting.playing === true,
      };
    }
  }
  return state;
}
