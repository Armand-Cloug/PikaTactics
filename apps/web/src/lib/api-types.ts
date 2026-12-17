import type {
  ApiErrorCode,
  InGameRole,
  Locale,
  PlatformPermission,
  PlatformRole,
  TeamPermission,
  TeamRole,
} from '@pika-tactics/types';

/** Formes renvoyées par l'API (miroir des schémas de réponse Fastify). */
export interface CurrentUser {
  id: string;
  steamId64: string;
  name: string;
  avatarUrl: string | null;
  displayName: string | null;
  personaName: string | null;
  bio: string | null;
  platformRole: PlatformRole;
  permissions: PlatformPermission[];
  createdAt: string;
  preferences: {
    locale: Locale;
    profileVisibility: 'PUBLIC' | 'TEAMS' | 'PRIVATE';
    reducedMotion: boolean;
  };
}

export interface TeamSummary {
  id: string;
  slug: string;
  name: string;
  tag: string | null;
  description: string | null;
  createdAt: string;
  memberCount: number;
  myRole: TeamRole;
  myPermissions: TeamPermission[];
}

export interface TeamMemberView {
  id: string;
  role: TeamRole;
  inGameRoles: InGameRole[];
  joinedAt: string;
  user: { id: string; steamId64: string; name: string; avatarUrl: string | null };
}

export interface SessionView {
  id: string;
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  current: boolean;
}

export interface ApiErrorPayload {
  code: ApiErrorCode;
  message: string;
  requestId?: string;
  details?: unknown;
}
