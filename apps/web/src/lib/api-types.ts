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

export type InvitationStatus = 'active' | 'expired' | 'revoked' | 'used';

export interface TeamInvitationView {
  id: string;
  role: TeamRole;
  steamId64: string | null;
  maxUses: number;
  uses: number;
  expiresAt: string;
  createdAt: string;
  createdBy: { id: string; name: string } | null;
  status: InvitationStatus;
}

export interface InvitationPreview {
  team: { name: string; tag: string | null; memberCount: number; slug: string | null };
  role: TeamRole;
  expiresAt: string;
  alreadyMember: boolean;
}

export type RosterSlot = 'STARTER' | 'SUBSTITUTE' | 'STAFF';

export interface RosterView {
  id: string;
  name: string;
  description: string | null;
  members: { slot: RosterSlot; position: number; member: TeamMemberView }[];
  updatedAt: string;
}

export interface PlaybookSummary {
  id: string;
  name: string;
  description: string | null;
  space: { kind: 'personal' | 'team'; team: { slug: string; name: string } | null };
  itemCount: number;
  createdBy: { id: string; name: string } | null;
  updatedAt: string;
  permissions: { edit: boolean };
}

export interface PlaybookDetail extends PlaybookSummary {
  items: { position: number; note: string | null; strategy: StrategySummary }[];
  hiddenCount: number;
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
  /** Étage inférieur (même repère que le radar principal). */
  lower: { url: string; width: number; height: number } | null;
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
  permissions: { edit: boolean; publish: boolean; delete: boolean; versions: boolean };
  /** Époque du document collaboratif (`strategy:<id>:<époque>`). */
  collabEpoch: number;
}

export interface StrategyComment {
  id: string;
  parentId: string | null;
  body: string;
  phaseId: string | null;
  elementId: string | null;
  author: { id: string; name: string; avatarUrl: string | null } | null;
  resolved: boolean;
  resolvedBy: { id: string; name: string } | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  permissions: { edit: boolean; resolve: boolean; delete: boolean };
}

export interface StrategyComments {
  comments: StrategyComment[];
  permissions: { create: boolean; moderate: boolean };
}

export interface AdminMap {
  id: string;
  slug: string;
  name: string;
  active: boolean;
  background: { url: string; mime: string; width: number; height: number; bytes: number } | null;
  sourcePath: string | null;
  lowerSourcePath: string | null;
  gameBuild: string | null;
  extractedAt: string | null;
  overviewPosX: number | null;
  overviewPosY: number | null;
  overviewScale: number | null;
  callouts: MapCalloutView[];
  strategyCount: number;
  updatedAt: string;
}

export type MapExtractionStatus = 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
export type MapExtractionStep = 'connect' | 'manifest' | 'index' | 'download' | 'decode' | 'import';
export type MapExtractionOutcome = 'created' | 'updated' | 'unchanged' | 'failed';
export type MapExtractionSkipReason =
  'LOWER_LEVEL' | 'DECODE_FAILED' | 'INVALID_IMAGE' | 'REJECTED';

export interface MapExtractionJob {
  id: string;
  status: MapExtractionStatus;
  activateNew: boolean;
  cancelRequested: boolean;
  step: MapExtractionStep | null;
  done: number;
  total: number;
  gameBuild: string | null;
  manifestId: string | null;
  downloadedBytes: number;
  results: { slug: string; name: string; outcome: MapExtractionOutcome }[];
  skipped: { name: string; reason: MapExtractionSkipReason }[];
  error: string | null;
  requestedBy: { id: string; name: string } | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface MapExtractionOverview {
  extractor: {
    configured: boolean;
    online: boolean;
    version: string | null;
    lastSeenAt: string | null;
  };
  jobs: MapExtractionJob[];
}
