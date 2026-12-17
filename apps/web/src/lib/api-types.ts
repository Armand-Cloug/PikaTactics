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

export interface Localized {
  fr: string;
  en: string;
}

export interface MapCalloutView {
  id: string;
  label: Localized;
  x: number;
  y: number;
}

export interface MapSummary {
  slug: string;
  name: Localized;
  kind: 'fictional' | 'official';
  background: { url: string; width: number; height: number } | null;
}

export interface MapDetail extends MapSummary {
  callouts: MapCalloutView[];
  vector: {
    outline: [number, number][];
    zones: {
      id: string;
      type: 'bombsite' | 'ct-spawn' | 't-spawn' | 'area';
      label: Localized;
      polygon: [number, number][];
    }[];
    areas: { id: string; polygon: [number, number][] }[];
  } | null;
  provenance: {
    sourcePath: string | null;
    gameBuild: string | null;
    extractedAt: string | null;
  } | null;
}

export interface StrategySummary {
  id: string;
  title: string;
  description: string | null;
  mapSlug: string;
  side: 'T' | 'CT';
  status: 'DRAFT' | 'PUBLISHED';
  tags: string[];
  revision: number;
  scope: { type: 'team'; slug: string; name: string } | { type: 'personal' };
  author: { id: string; name: string } | null;
  updatedBy: { id: string; name: string } | null;
  createdAt: string;
  updatedAt: string;
}

export interface StrategyDetail extends StrategySummary {
  document: unknown;
  permissions: { edit: boolean; publish: boolean; delete: boolean };
}

export interface AdminMap {
  id: string;
  slug: string;
  name: string;
  active: boolean;
  background: { url: string; mime: string; width: number; height: number; bytes: number } | null;
  sourcePath: string | null;
  gameBuild: string | null;
  extractedAt: string | null;
  overviewPosX: number | null;
  overviewPosY: number | null;
  overviewScale: number | null;
  callouts: MapCalloutView[];
  strategyCount: number;
  updatedAt: string;
}
