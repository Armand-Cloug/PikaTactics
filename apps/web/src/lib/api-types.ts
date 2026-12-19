import type {
  DocumentedKey,
  EconomyRules,
  EconomySide,
  RulesDiff,
  ScenarioDocument,
} from '@pika-tactics/economy-engine';
import type {
  ApiErrorCode,
  InGameRole,
  Locale,
  PlatformPermission,
  PlatformRole,
  TeamPermission,
  TeamRole,
} from '@pika-tactics/types';
import type {
  Attendance,
  Availability,
  ExerciseCategory,
  LeetifyObjectiveMetric,
  MatchFormat,
  MatchPick,
  MatchPrepKind,
  MatchSide,
  MatchStatus,
  MatchVeto,
  ObjectiveMeasure,
  ObjectiveStatus,
  PublicationSnapshot,
  QuestionContent,
  QuestionType as ValidationQuestionType,
  QuestionView as ValidationQuestionView,
  QuizDifficulty as ValidationQuizDifficulty,
  QuizTheme as ValidationQuizTheme,
  TrainingItemKind,
  TrainingItemStatus,
  TrainingKind,
  TrainingStatus,
} from '@pika-tactics/validation';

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
    shareLeetifyWithTeams: boolean;
    timeZone: string;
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
  lineupCount: number;
  createdBy: { id: string; name: string } | null;
  updatedAt: string;
  permissions: { edit: boolean };
}

export interface PlaybookDetail extends PlaybookSummary {
  items: { position: number; note: string | null; strategy: StrategySummary }[];
  lineups: { position: number; note: string | null; lineup: LineupSummary }[];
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
  activeDuty: boolean;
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
  /** Version de la carte (Utility Lab). */
  version: number;
  calibration: { posX: number; posY: number; scale: number } | null;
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
  activeDuty: boolean;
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
  layoutVersion: number;
  layoutChangedAt: string | null;
  lineupCount: number;
  updatedAt: string;
}

export type MapExtractionStatus = 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
export type MapExtractionStep = 'connect' | 'manifest' | 'index' | 'download' | 'decode' | 'import';
export type MapExtractionOutcome = 'created' | 'updated' | 'unchanged' | 'failed';
export type MapExtractionSkipReason =
  'LOWER_LEVEL' | 'DECODE_FAILED' | 'INVALID_IMAGE' | 'REJECTED';

export type ExtractionKind = 'MAPS' | 'ECONOMY';

export interface MapExtractionJob {
  id: string;
  kind: ExtractionKind;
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

export type GrenadeType = 'SMOKE' | 'FLASH' | 'HE' | 'MOLOTOV' | 'INCENDIARY' | 'DECOY';
export type LineupSide = 'T' | 'CT' | 'BOTH';
export type LineupDifficulty = 'EASY' | 'MEDIUM' | 'HARD';
export type LineupMovement = 'STAND' | 'CROUCH' | 'JUMP' | 'WALK' | 'RUN' | 'RUN_JUMP';
export type LineupClick = 'LEFT' | 'RIGHT' | 'BOTH';
export type LineupVerification = 'UNVERIFIED' | 'VERIFIED' | 'BROKEN';
export type MapFloor = 'MAIN' | 'LOWER';
export type LineupMediaKind = 'POSITION' | 'AIM' | 'RESULT' | 'OTHER';

export interface LineupPoint {
  x: number;
  y: number;
  floor: MapFloor;
}

export interface LineupMedia {
  id: string;
  url: string;
  kind: LineupMediaKind;
  caption: string | null;
  width: number;
  height: number;
  bytes: number;
}

export interface LineupSummary {
  id: string;
  title: string;
  description: string | null;
  mapSlug: string;
  side: LineupSide;
  grenade: GrenadeType;
  status: 'DRAFT' | 'PUBLISHED';
  difficulty: LineupDifficulty;
  movement: LineupMovement;
  click: LineupClick;
  throw: LineupPoint;
  landing: LineupPoint;
  tags: string[];
  hasSetpos: boolean;
  verification: {
    status: LineupVerification;
    outdated: boolean;
    mapVersion: number;
    currentMapVersion: number;
    at: string | null;
    by: { id: string; name: string } | null;
    note: string | null;
  };
  scope: { type: 'team'; slug: string; name: string } | { type: 'personal' };
  author: { id: string; name: string } | null;
  favorite: boolean;
  cover: LineupMedia | null;
  mediaCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface LineupDetail extends LineupSummary {
  throwSpot: string | null;
  aim: string | null;
  instructions: string | null;
  setpos: string | null;
  videoUrl: string | null;
  media: LineupMedia[];
  updatedBy: { id: string; name: string } | null;
  strategies: { id: string; title: string }[];
  source: { id: string; title: string } | null;
  permissions: { edit: boolean; publish: boolean; delete: boolean; verify: boolean };
}

export type RuleSetStatus = 'DRAFT' | 'ACTIVE' | 'ARCHIVED';

export interface RuleSetSummary {
  id: string;
  version: number;
  status: RuleSetStatus;
  gameBuild: string | null;
  manifestId: string | null;
  extractedAt: string | null;
  activatedAt: string | null;
  activatedBy: { id: string; name: string } | null;
  createdAt: string;
  itemCount: number;
  unconfirmed: DocumentedKey[];
}

export interface RuleSetDetail extends RuleSetSummary {
  rules: EconomyRules;
  sources: {
    files: { path: string; bytes: number; crc32: number }[];
    skipped: { id: string; reason: string }[];
  };
  changes: RulesDiff;
}

export interface AdminRuleSetDetail extends RuleSetDetail {
  diffFromActive: RulesDiff | null;
  scenarioCount: number;
}

export interface EconomyScenarioSummary {
  id: string;
  title: string;
  description: string | null;
  side: EconomySide;
  round: number;
  revision: number;
  scope: { type: 'team'; slug: string; name: string } | { type: 'personal' };
  ruleSet: { id: string; version: number; status: RuleSetStatus };
  strategy: { id: string; title: string } | null;
  author: { id: string; name: string } | null;
  updatedBy: { id: string; name: string } | null;
  createdAt: string;
  updatedAt: string;
}

export interface EconomyScenarioDetail extends EconomyScenarioSummary {
  document: ScenarioDocument;
  permissions: { edit: boolean; delete: boolean };
}

/* ------------------------------------------------------------------ */
/* Analytics (Leetify, v0.7) : métriques telles que fournies par       */
/* l'API publique Leetify, jamais renommées ni recalculées.             */
/* ------------------------------------------------------------------ */

export type Metric = number | null | undefined;

export const LEETIFY_RATING_KEYS = [
  'aim',
  'positioning',
  'utility',
  'clutch',
  'opening',
  'ct_leetify',
  't_leetify',
] as const;
export type LeetifyRatingKey = (typeof LEETIFY_RATING_KEYS)[number];

export const LEETIFY_RANK_KEYS = [
  'premier',
  'leetify',
  'faceit',
  'faceit_elo',
  'wingman',
  'renown',
] as const;
export type LeetifyRankKey = (typeof LEETIFY_RANK_KEYS)[number];

export type LeetifyProfileStatKey =
  | 'accuracy_enemy_spotted'
  | 'accuracy_head'
  | 'counter_strafing_good_shots_ratio'
  | 'ct_opening_aggression_success_rate'
  | 'ct_opening_duel_success_percentage'
  | 'flashbang_hit_foe_avg_duration'
  | 'flashbang_hit_foe_per_flashbang'
  | 'flashbang_hit_friend_per_flashbang'
  | 'flashbang_leading_to_kill'
  | 'flashbang_thrown'
  | 'he_foes_damage_avg'
  | 'he_friends_damage_avg'
  | 'preaim'
  | 'reaction_time_ms'
  | 'spray_accuracy'
  | 't_opening_aggression_success_rate'
  | 't_opening_duel_success_percentage'
  | 'traded_deaths_success_percentage'
  | 'trade_kill_opportunities_per_round'
  | 'trade_kills_success_percentage'
  | 'utility_on_death_avg';

export type LeetifyPlayerStatKey =
  | 'mvps'
  | 'preaim'
  | 'reaction_time'
  | 'accuracy'
  | 'accuracy_enemy_spotted'
  | 'accuracy_head'
  | 'shots_fired_enemy_spotted'
  | 'shots_fired'
  | 'shots_hit_enemy_spotted'
  | 'shots_hit_friend'
  | 'shots_hit_friend_head'
  | 'shots_hit_foe'
  | 'shots_hit_foe_head'
  | 'utility_on_death_avg'
  | 'he_foes_damage_avg'
  | 'he_friends_damage_avg'
  | 'he_thrown'
  | 'molotov_thrown'
  | 'smoke_thrown'
  | 'counter_strafing_shots_all'
  | 'counter_strafing_shots_bad'
  | 'counter_strafing_shots_good'
  | 'counter_strafing_shots_good_ratio'
  | 'flashbang_hit_foe'
  | 'flashbang_leading_to_kill'
  | 'flashbang_hit_foe_avg_duration'
  | 'flashbang_hit_friend'
  | 'flashbang_thrown'
  | 'flash_assist'
  | 'score'
  | 'initial_team_number'
  | 'spray_accuracy'
  | 'total_kills'
  | 'total_deaths'
  | 'kd_ratio'
  | 'rounds_survived'
  | 'rounds_survived_percentage'
  | 'dpr'
  | 'total_assists'
  | 'total_damage'
  | 'leetify_rating'
  | 'ct_leetify_rating'
  | 't_leetify_rating'
  | 'multi1k'
  | 'multi2k'
  | 'multi3k'
  | 'multi4k'
  | 'multi5k'
  | 'rounds_count'
  | 'rounds_won'
  | 'rounds_lost'
  | 'total_hs_kills'
  | 'trade_kill_opportunities'
  | 'trade_kill_attempts'
  | 'trade_kills_succeed'
  | 'trade_kill_attempts_percentage'
  | 'trade_kills_success_percentage'
  | 'trade_kill_opportunities_per_round'
  | 'traded_death_opportunities'
  | 'traded_death_attempts'
  | 'traded_deaths_succeed'
  | 'traded_death_attempts_percentage'
  | 'traded_deaths_success_percentage'
  | 'traded_deaths_opportunities_per_round';

export interface LeetifyRecentMatch {
  id: string;
  finished_at?: string | null;
  data_source?: string | null;
  outcome?: string | null;
  rank?: Metric;
  rank_type?: string | null;
  map_name?: string | null;
  leetify_rating?: Metric;
  score?: Metric[];
  preaim?: Metric;
  reaction_time_ms?: Metric;
  accuracy_enemy_spotted?: Metric;
  accuracy_head?: Metric;
  spray_accuracy?: Metric;
}

export interface LeetifyProfile {
  privacy_mode?: string | null;
  winrate?: Metric;
  total_matches?: Metric;
  first_match_date?: string | null;
  name?: string | null;
  steam64_id: string;
  id?: string | null;
  ranks?:
    | ({ [K in LeetifyRankKey]?: Metric } & {
        competitive?: { map_name: string; rank?: Metric }[];
      })
    | null;
  rating?: { [K in LeetifyRatingKey]?: Metric } | null;
  stats?: { [K in LeetifyProfileStatKey]?: Metric } | null;
  recent_matches?: LeetifyRecentMatch[];
}

export type LeetifyPlayerStats = { [K in LeetifyPlayerStatKey]?: Metric } & {
  steam64_id: string;
  name?: string | null;
};

export interface LeetifyTeamScore {
  team_number?: Metric;
  score?: Metric;
}

export interface LeetifyMatch {
  id: string;
  finished_at?: string | null;
  data_source?: string | null;
  map_name?: string | null;
  has_banned_player?: boolean | null;
  team_scores?: LeetifyTeamScore[];
  stats?: LeetifyPlayerStats[];
}

export type LeetifyCompactMatch = Omit<LeetifyMatch, 'stats'> & {
  player: LeetifyPlayerStats | null;
};

export interface AnalyticsSubject {
  userId: string;
  steamId64: string;
  name: string;
  avatarUrl: string | null;
  self: boolean;
}

export interface LeetifySource {
  provider: 'leetify';
  fetchedAt: string;
  expiresAt: string;
}

export interface AnalyticsProfileResponse {
  subject: AnalyticsSubject;
  source: LeetifySource;
  profile: LeetifyProfile;
}

export interface AnalyticsMatchesResponse {
  subject: AnalyticsSubject;
  source: LeetifySource;
  matches: LeetifyCompactMatch[];
}

export interface AnalyticsMatchResponse {
  subject: AnalyticsSubject;
  source: LeetifySource;
  match: LeetifyMatch;
}

export interface TeamMemberAnalytics {
  user: { id: string; name: string; avatarUrl: string | null };
  self: boolean;
  status: 'ok' | 'not_shared' | 'no_data' | 'unavailable';
  summary: {
    name?: string | null;
    steam64Id: string;
    winrate?: Metric;
    totalMatches?: Metric;
    ranks: { [K in LeetifyRankKey]?: Metric } | null;
    rating: { [K in LeetifyRatingKey]?: Metric } | null;
    fetchedAt: string;
    expiresAt: string;
  } | null;
}

export interface TeamAnalyticsResponse {
  configured: boolean;
  members: TeamMemberAnalytics[];
  truncated: boolean;
}

export const LEETIFY_USAGE_COUNTERS = [
  'calls',
  'cacheHits',
  'success',
  'notFound',
  'rateLimited',
  'budgetRefused',
  'failures',
  'invalid',
] as const;
export type LeetifyUsageCounter = (typeof LEETIFY_USAGE_COUNTERS)[number];

export interface LeetifyAdminStatus {
  configured: boolean;
  limits: {
    perMinute: number;
    perDay: number;
    profileTtlSeconds: number;
    matchTtlSeconds: number;
    timeoutMs: number;
    host: string;
  };
  budget: { minuteUsed: number; dayUsed: number };
  cooldownUntil: string | null;
  breakerOpenUntil: string | null;
  lastError: { reason: string; status: number | null; at: string } | null;
  usage: ({ day: string } & Record<LeetifyUsageCounter, number>)[];
  cachedEntries: number;
}

/* ---------- Training & Match Center (v0.8) ---------- */

export interface PersonRef {
  id: string;
  name: string;
  avatarUrl: string | null;
}

export interface TeamRef {
  slug: string;
  name: string;
  tag: string | null;
}

export interface AvailabilityCounts {
  participants: number;
  available: number;
  maybe: number;
  unavailable: number;
}

export interface ChecklistItemView {
  id: string;
  label: string;
  position: number;
  done: boolean;
  doneAt: string | null;
  doneBy: PersonRef | null;
}

export interface EventCommentView {
  id: string;
  body: string;
  author: PersonRef;
  createdAt: string;
  edited: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

export interface TrainingSessionSummary {
  id: string;
  team: TeamRef;
  kind: TrainingKind;
  title: string;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  opponent: string | null;
  location: string | null;
  status: TrainingStatus;
  match: { id: string; opponentName: string; scheduledAt: string } | null;
  availability: AvailabilityCounts;
  items: { total: number; done: number };
  myAvailability: Availability | null;
  updatedAt: string;
}

export interface TrainingItemView {
  id: string;
  position: number;
  kind: TrainingItemKind;
  title: string;
  strategy: { id: string; title: string; mapSlug: string; side: 'T' | 'CT' } | null;
  lineup: { id: string; title: string; mapSlug: string; grenade: string } | null;
  playbook: { id: string; title: string } | null;
  exercise: { id: string; title: string; category: ExerciseCategory } | null;
  restricted: boolean;
  durationMinutes: number | null;
  instructions: string | null;
  status: TrainingItemStatus;
  rating: number | null;
  ratingNote: string | null;
}

export interface TrainingParticipantView {
  member: TeamMemberView;
  availability: Availability;
  availabilityNote: string | null;
  respondedAt: string | null;
  evaluation: {
    attendance: Attendance | null;
    rating: number | null;
    feedback: string | null;
    evaluatedAt: string | null;
    evaluatedBy: PersonRef | null;
  } | null;
}

export interface TrainingSessionDetail extends TrainingSessionSummary {
  goals: string | null;
  notes: string | null;
  report: string | null;
  reportedAt: string | null;
  createdBy: PersonRef | null;
  updatedBy: PersonRef | null;
  createdAt: string;
  plan: TrainingItemView[];
  participants: TrainingParticipantView[];
  checklist: ChecklistItemView[];
  comments: EventCommentView[];
  canManage: boolean;
  myMemberId: string;
}

export interface TrainingExerciseView {
  id: string;
  title: string;
  description: string | null;
  category: ExerciseCategory;
  durationMinutes: number | null;
  mapSlug: string | null;
  usage: number;
  createdBy: PersonRef | null;
  updatedAt: string;
}

export interface ObjectiveView {
  id: string;
  scope: 'TEAM' | 'INDIVIDUAL';
  member: TeamMemberView | null;
  title: string;
  description: string | null;
  measure: ObjectiveMeasure;
  unit: string | null;
  baseline: number | null;
  target: number | null;
  dueDate: string | null;
  status: ObjectiveStatus;
  achievedAt: string | null;
  leetifyMetric: LeetifyObjectiveMetric | null;
  current: { value: number; recordedOn: string } | null;
  progress: number | null;
  checkpointCount: number;
  createdBy: PersonRef | null;
  updatedAt: string;
  canEdit: boolean;
}

export interface ObjectiveCheckpointView {
  id: string;
  value: number | null;
  note: string | null;
  recordedOn: string;
  session: { id: string; title: string } | null;
  recordedBy: PersonRef | null;
  createdAt: string;
}

export interface ObjectiveDetail extends ObjectiveView {
  checkpoints: ObjectiveCheckpointView[];
}

export interface RatingAverage {
  value: number | null;
  count: number;
}

export interface TeamProgress {
  window: { from: string; to: string };
  sessions: { planned: number; done: number; cancelled: number };
  months: { month: string; done: number }[];
  plan: { total: number; done: number; skipped: number };
  strategies: { strategyId: string | null; title: string; worked: number; rating: RatingAverage }[];
  attendance: { recorded: number; present: number; late: number; absent: number } | null;
  objectives: { active: number; achieved: number; abandoned: number };
}

export interface MemberProgress {
  window: { from: string; to: string };
  member: TeamMemberView;
  attendance: {
    invited: number;
    present: number;
    late: number;
    absent: number;
    unrecorded: number;
  };
  availability: {
    answered: number;
    available: number;
    maybe: number;
    unavailable: number;
    unknown: number;
  };
  rating: RatingAverage;
  evaluations: {
    session: { id: string; title: string; startsAt: string; kind: TrainingKind };
    attendance: Attendance | null;
    rating: number | null;
    feedback: string | null;
  }[];
  objectives: ObjectiveView[];
}

export interface MatchSummaryMap {
  mapSlug: string;
  pickedBy: MatchPick | null;
  scoreUs: number | null;
  scoreThem: number | null;
}

export interface MatchSummary {
  id: string;
  team: TeamRef;
  opponentName: string;
  opponentTag: string | null;
  competition: string | null;
  scheduledAt: string;
  format: MatchFormat;
  status: MatchStatus;
  maps: MatchSummaryMap[];
  series: { us: number; them: number };
  availability: AvailabilityCounts;
  myAvailability: Availability | null;
  updatedAt: string;
}

export interface MatchMapView extends MatchSummaryMap {
  id: string;
  position: number;
  startingSide: MatchSide | null;
  notes: string | null;
  leetify: { gameId: string; linkedBy: PersonRef | null; canUnlink: boolean } | null;
}

export interface MatchPrepItemView {
  id: string;
  position: number;
  kind: MatchPrepKind;
  title: string;
  mapSlug: string | null;
  refId: string | null;
  restricted: boolean;
  note: string | null;
}

export interface VetoIssueView {
  code: string;
  expected?: number;
  actual?: number;
  maps?: string[];
  index?: number;
  reason?: string;
}

export interface MatchDetail extends MatchSummary {
  roster: { id: string; name: string } | null;
  notes: string | null;
  report: string | null;
  reportedAt: string | null;
  createdBy: PersonRef | null;
  updatedBy: PersonRef | null;
  createdAt: string;
  veto: MatchVeto;
  vetoIssues: VetoIssueView[];
  maps: MatchMapView[];
  participants: {
    member: TeamMemberView;
    availability: Availability;
    availabilityNote: string | null;
    respondedAt: string | null;
    responsibility: string | null;
  }[];
  prep: MatchPrepItemView[];
  checklist: ChecklistItemView[];
  comments: EventCommentView[];
  trainings: { id: string; title: string; startsAt: string; status: TrainingStatus }[];
  canManage: boolean;
  myMemberId: string;
}

export type AgendaEvent =
  | {
      type: 'TRAINING';
      id: string;
      team: TeamRef;
      title: string;
      kind: TrainingKind;
      startsAt: string;
      endsAt: string;
      status: TrainingStatus;
      myAvailability: Availability | null;
    }
  | {
      type: 'MATCH';
      id: string;
      team: TeamRef;
      title: string;
      format: MatchFormat;
      startsAt: string;
      status: MatchStatus;
      myAvailability: Availability | null;
    };

// ─── Community Hub (v0.9) ─────────────────────────────────────────────────────

export type PublicationKind = 'STRATEGY' | 'PLAYBOOK' | 'LINEUP' | 'EXERCISE' | 'QUIZ';
export type PublicationVisibility = 'LINK' | 'PUBLIC';
export type PublicationStatus = 'ACTIVE' | 'HIDDEN';
export type CommunitySort = 'recent' | 'top' | 'copies' | 'favorites';
export type ReportReason =
  'SPAM' | 'ABUSE' | 'ILLEGAL' | 'PRIVATE_DATA' | 'CHEATING' | 'COPYRIGHT' | 'OTHER';
export type ReportTargetType = 'PUBLICATION' | 'COMMENT' | 'USER';
export type ReportStatus = 'OPEN' | 'RESOLVED' | 'DISMISSED';

export interface CommunityAuthor {
  id: string;
  name: string;
  avatarUrl: string | null;
}

export interface PublicationMediaView {
  id: string;
  url: string;
  kind: LineupMediaKind;
  caption: string | null;
  width: number;
  height: number;
}

export interface PublicationSummary {
  id: string;
  kind: PublicationKind;
  visibility: PublicationVisibility;
  status: PublicationStatus;
  title: string;
  summary: string | null;
  language: 'fr' | 'en';
  tags: string[];
  mapSlug: string | null;
  side: LineupSide | null;
  grenade: GrenadeType | null;
  author: CommunityAuthor | null;
  team: { name: string; tag: string | null } | null;
  stats: {
    ratingCount: number;
    ratingAverage: number | null;
    favoriteCount: number;
    copyCount: number;
    commentCount: number;
  };
  contentVersion: number;
  publishedAt: string;
  contentUpdatedAt: string;
  cover: PublicationMediaView | null;
  favorite: boolean;
}

export type RatingBlock = 'anonymous' | 'author' | 'team' | 'new-account';
export type CommentBlock = 'anonymous' | 'new-account' | 'disabled';

export interface PublicationDetail extends PublicationSummary {
  allowComments: boolean;
  snapshot: PublicationSnapshot;
  media: PublicationMediaView[];
  viewer: {
    authenticated: boolean;
    rating: number | null;
    canManage: boolean;
    canModerate: boolean;
    ratingBlocked: RatingBlock | null;
    commentBlocked: CommentBlock | null;
    viaLink: boolean;
  };
  manage: {
    source: { id: string; title: string; updatedAfter: boolean } | null;
    teamSlug: string | null;
    hiddenReason: string | null;
    hiddenAt: string | null;
    openReportCount: number;
    snapshotBytes: number;
  } | null;
}

export interface MyPublication extends PublicationSummary {
  hiddenReason: string | null;
  teamSlug: string | null;
  sourceDeleted: boolean;
  openReportCount: number;
}

export interface PublicationPage {
  publications: PublicationSummary[];
  page: number;
  total: number;
  pageSize: number;
}

export interface ShareLink {
  url: string;
  token: string;
}

export interface CommunityCommentView {
  id: string;
  parentId: string | null;
  author: CommunityAuthor | null;
  body: string | null;
  status: 'VISIBLE' | 'HIDDEN';
  hiddenReason: string | null;
  createdAt: string;
  editedAt: string | null;
  permissions: { edit: boolean; delete: boolean };
}

export interface CommunityAuthorProfile {
  author: CommunityAuthor & { bio: string | null; memberSince: string | null };
  publications: PublicationSummary[];
}

export interface Provenance {
  publicationId: string | null;
  title: string;
  version: number;
  copiedAt: string;
  available: boolean;
  author: CommunityAuthor | null;
}

export interface ModerationReport {
  id: string;
  targetType: ReportTargetType;
  reason: ReportReason;
  details: string | null;
  status: ReportStatus;
  createdAt: string;
  reporter: CommunityAuthor | null;
  resolution: { note: string | null; at: string | null; by: CommunityAuthor | null } | null;
  openOnTarget: number;
  publication: {
    id: string;
    title: string;
    kind: PublicationKind;
    visibility: PublicationVisibility;
    status: PublicationStatus;
    hiddenReason: string | null;
    author: CommunityAuthor | null;
    team: { name: string; tag: string | null } | null;
  } | null;
  comment: {
    id: string;
    body: string;
    status: 'VISIBLE' | 'HIDDEN';
    hiddenReason: string | null;
    publicationId: string;
    publicationTitle: string;
    author: CommunityAuthor | null;
  } | null;
  user: (CommunityAuthor & { banned: boolean }) | null;
}

export interface ModerationSummary {
  open: Record<ReportTargetType, number>;
  hiddenPublications: number;
  hiddenComments: number;
}

export interface HiddenPublication {
  id: string;
  title: string;
  kind: PublicationKind;
  hiddenReason: string | null;
  hiddenAt: string | null;
  hiddenBy: CommunityAuthor | null;
  author: CommunityAuthor | null;
}

// ─── Academy (v0.9) ───────────────────────────────────────────────────────────

export type QuizTheme = ValidationQuizTheme;
export type QuizDifficulty = ValidationQuizDifficulty;
export type QuestionType = ValidationQuestionType;
export type QuestionView = ValidationQuestionView;
export type AttemptMode = 'QUIZ' | 'GENERATED' | 'REVIEW';

export interface QuizSummary {
  id: string;
  title: string;
  description: string | null;
  theme: QuizTheme;
  difficulty: QuizDifficulty;
  status: 'DRAFT' | 'PUBLISHED';
  questionCount: number;
  scope: { type: 'team'; slug: string; name: string } | { type: 'personal' };
  author: PersonRef | null;
  updatedAt: string;
}

export interface QuizQuestionDetail {
  id: string;
  type: QuestionType;
  prompt: string;
  explanation: string | null;
  strategy: { id: string; title: string } | null;
  content: QuestionContent | null;
}

export interface QuizDetail extends QuizSummary {
  permissions: { edit: boolean; delete: boolean; results: boolean; share: boolean };
  questions: QuizQuestionDetail[] | null;
  myAttempts: { id: string; score: number; questionCount: number; completedAt: string | null }[];
  publicationId: string | null;
}

export interface QuizResults {
  questionCount: number;
  members: {
    member: PersonRef;
    attempts: number;
    bestScore: number | null;
    lastScore: number | null;
    lastCompletedAt: string | null;
  }[];
}

export interface AttemptSummary {
  id: string;
  mode: AttemptMode;
  title: string;
  theme: QuizTheme;
  difficulty: QuizDifficulty;
  questionCount: number;
  answeredCount: number;
  correctCount: number;
  score: number;
  startedAt: string;
  completedAt: string | null;
  quizId: string | null;
  generator: unknown;
}

export interface AttemptQuestion {
  position: number;
  type: QuestionType;
  prompt: string;
  view: QuestionView;
  strategy: { id: string; title: string } | null;
  result: AnswerResult | null;
}

export interface AnswerResult {
  answer: unknown;
  correct: boolean;
  score: number;
  solution: unknown;
  explanation: string | null;
  detail?: unknown;
}

export interface AttemptDetail extends AttemptSummary {
  questions: AttemptQuestion[];
}

export interface AcademyOverview {
  generators: {
    maps: { slug: string; name: Localized; callouts: number; available: boolean }[];
    ruleSetVersion: number | null;
    lineupSpaces: {
      kind: 'personal' | 'team';
      slug: string | null;
      name: string | null;
      lineups: number;
      available: boolean;
    }[];
  };
  reviewCount: number;
  attemptsToday: number;
}

export interface AcademyProgress {
  days: number;
  themes: {
    theme: QuizTheme;
    attempts: number;
    questions: number;
    averagePercent: number | null;
    recentPercent: number | null;
    lastAt: string | null;
  }[];
  reviewCount: number;
}
