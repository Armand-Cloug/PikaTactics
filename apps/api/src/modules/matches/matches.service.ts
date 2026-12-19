import type { Prisma } from '@pika-tactics/database';
import { teamRoleHas } from '@pika-tactics/types';
import {
  AVAILABILITIES,
  DECIDER_SIDE_RULES,
  MATCH_FORMATS,
  MATCH_PICKS,
  MATCH_PREP_KINDS,
  MATCH_SIDES,
  MATCH_STATUSES,
  PICK_SIDE_RULES,
  TRAINING_STATUSES,
  VETO_ACTIONS,
  VETO_PRESET_IDS,
  VETO_STARTERS,
  VETO_TEAMS,
  initialMatchVeto,
  matchVetoIssues,
  matchVetoSchema,
  seriesScore,
  type MatchFormat,
  type MatchVeto,
} from '@pika-tactics/validation';
import { z } from 'zod';
import {
  availabilityCounts,
  availabilityCountsSchema,
  checklistItemSchema,
  eventCommentViewSchema,
  personSchema,
  personSelect,
  teamRefSchema,
  toPerson,
  toTeamRef,
  type EventAccess,
} from '../events/events.shared';
import { listUsableMaps } from '../maps/maps.service';
import { memberSchema, memberUserSelect, toMember } from '../teams/teams.routes';
import type { Database } from '@pika-tactics/database';

/** Document de veto lu en base ; illisible (ne devrait pas arriver) : document initial. */
export function parseVeto(value: unknown, format: MatchFormat): MatchVeto {
  const parsed = matchVetoSchema.safeParse(value);
  return parsed.success ? parsed.data : initialMatchVeto(format, []);
}

/** Cartes utilisables (actives avec radar, ou intégrées) et pool Active Duty par défaut. */
export async function usableMaps(db: Database) {
  const maps = await listUsableMaps(db);
  return {
    slugs: new Set(maps.map((map) => map.slug)),
    activeDuty: maps.filter((map) => map.activeDuty).map((map) => map.slug),
  };
}

/** Schéma de réponse du veto (sans transformation, pour la sérialisation). */
const vetoViewSchema = z.object({
  version: z.literal(1),
  rule: z.object({
    version: z.literal(1),
    preset: z.enum(VETO_PRESET_IDS).nullable(),
    steps: z.array(
      z.object({
        team: z.enum(VETO_TEAMS),
        action: z.enum(VETO_ACTIONS),
        side: z.enum(PICK_SIDE_RULES),
      }),
    ),
    decider: z.object({ side: z.enum(DECIDER_SIDE_RULES) }).nullable(),
  }),
  pool: z.array(z.string()),
  starter: z.enum(VETO_STARTERS).nullable(),
  plan: z.object({ ours: z.array(z.string()), theirs: z.array(z.string()), notes: z.string() }),
  result: z.array(z.string()).nullable(),
});

const vetoIssueSchema = z.object({
  code: z.string(),
  expected: z.number().int().optional(),
  actual: z.number().int().optional(),
  maps: z.array(z.string()).optional(),
  index: z.number().int().optional(),
  reason: z.string().optional(),
});

const summaryMapSchema = z.object({
  mapSlug: z.string(),
  pickedBy: z.enum(MATCH_PICKS).nullable(),
  scoreUs: z.number().int().nullable(),
  scoreThem: z.number().int().nullable(),
});

export const matchSummarySchema = z.object({
  id: z.string(),
  team: teamRefSchema,
  opponentName: z.string(),
  opponentTag: z.string().nullable(),
  competition: z.string().nullable(),
  scheduledAt: z.iso.datetime(),
  format: z.enum(MATCH_FORMATS),
  status: z.enum(MATCH_STATUSES),
  maps: z.array(summaryMapSchema),
  /** Cartes gagnées d'après les scores saisis par l'équipe. */
  series: z.object({ us: z.number().int(), them: z.number().int() }),
  availability: availabilityCountsSchema,
  myAvailability: z.enum(AVAILABILITIES).nullable(),
  updatedAt: z.iso.datetime(),
});
export type MatchSummary = z.infer<typeof matchSummarySchema>;

export const matchSummaryInclude = {
  team: { select: { slug: true, name: true, tag: true } },
  participants: { select: { memberId: true, availability: true } },
  maps: {
    orderBy: { position: 'asc' },
    select: { mapSlug: true, pickedBy: true, scoreUs: true, scoreThem: true },
  },
} satisfies Prisma.MatchInclude;

type SummaryRow = Prisma.MatchGetPayload<{ include: typeof matchSummaryInclude }>;

export function toMatchSummary(row: SummaryRow, viewerMemberId: string | null): MatchSummary {
  const mine = row.participants.find((entry) => entry.memberId === viewerMemberId);
  const maps = row.maps.map((map) => ({
    mapSlug: map.mapSlug,
    pickedBy: map.pickedBy,
    scoreUs: map.scoreUs,
    scoreThem: map.scoreThem,
  }));
  return {
    id: row.id,
    team: toTeamRef(row.team),
    opponentName: row.opponentName,
    opponentTag: row.opponentTag,
    competition: row.competition,
    scheduledAt: row.scheduledAt.toISOString(),
    format: row.format,
    status: row.status,
    maps,
    series: seriesScore(maps),
    availability: availabilityCounts(row.participants),
    myAvailability: mine?.availability ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

const matchMapSchema = summaryMapSchema.extend({
  id: z.string(),
  position: z.number().int(),
  startingSide: z.enum(MATCH_SIDES).nullable(),
  notes: z.string().nullable(),
  /** Match Leetify lié par un membre (identifiant seulement, aucune donnée stockée). */
  leetify: z
    .object({ gameId: z.string(), linkedBy: personSchema.nullable(), canUnlink: z.boolean() })
    .nullable(),
});

const prepItemSchema = z.object({
  id: z.string(),
  position: z.number().int(),
  kind: z.enum(MATCH_PREP_KINDS),
  title: z.string(),
  mapSlug: z.string().nullable(),
  /** Ressource liée ; null si supprimée ou non visible (brouillon). */
  refId: z.string().nullable(),
  restricted: z.boolean(),
  note: z.string().nullable(),
});

export const matchDetailSchema = matchSummarySchema.extend({
  roster: z.object({ id: z.string(), name: z.string() }).nullable(),
  notes: z.string().nullable(),
  report: z.string().nullable(),
  reportedAt: z.iso.datetime().nullable(),
  createdBy: personSchema.nullable(),
  updatedBy: personSchema.nullable(),
  createdAt: z.iso.datetime(),
  veto: vetoViewSchema,
  vetoIssues: z.array(vetoIssueSchema),
  maps: z.array(matchMapSchema),
  participants: z.array(
    z.object({
      member: memberSchema,
      availability: z.enum(AVAILABILITIES),
      availabilityNote: z.string().nullable(),
      respondedAt: z.iso.datetime().nullable(),
      responsibility: z.string().nullable(),
    }),
  ),
  prep: z.array(prepItemSchema),
  checklist: z.array(checklistItemSchema),
  comments: z.array(eventCommentViewSchema),
  trainings: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      startsAt: z.iso.datetime(),
      status: z.enum(TRAINING_STATUSES),
    }),
  ),
  canManage: z.boolean(),
  myMemberId: z.string(),
});
export type MatchDetail = z.infer<typeof matchDetailSchema>;

export const matchDetailInclude = {
  team: { select: { slug: true, name: true, tag: true } },
  roster: { select: { id: true, name: true } },
  createdBy: { select: personSelect },
  updatedBy: { select: personSelect },
  participants: {
    include: { member: { include: { user: { select: memberUserSelect } } } },
    orderBy: { member: { joinedAt: 'asc' } },
  },
  maps: { orderBy: { position: 'asc' }, include: { leetifyLinkedBy: { select: personSelect } } },
  prepItems: {
    orderBy: { position: 'asc' },
    include: {
      strategy: { select: { id: true, status: true } },
      lineup: { select: { id: true, status: true } },
      playbook: { select: { id: true } },
      scenario: { select: { id: true } },
    },
  },
  trainings: {
    orderBy: { startsAt: 'asc' },
    select: { id: true, title: true, startsAt: true, status: true },
  },
} satisfies Prisma.MatchInclude;

type DetailRow = Prisma.MatchGetPayload<{ include: typeof matchDetailInclude }>;

export function toMatchDetail(
  row: DetailRow,
  access: EventAccess,
  extras: {
    checklist: z.infer<typeof checklistItemSchema>[];
    comments: z.infer<typeof eventCommentViewSchema>[];
  },
): MatchDetail {
  const seesDrafts = teamRoleHas(access.member.role, 'team.strategies.edit');
  const veto = parseVeto(row.veto, row.format);
  const summary = toMatchSummary(
    {
      ...row,
      participants: row.participants.map((entry) => ({
        memberId: entry.memberId,
        availability: entry.availability,
      })),
    },
    access.member.id,
  );
  return {
    ...summary,
    roster: row.roster,
    notes: row.notes,
    report: row.report,
    reportedAt: row.reportedAt?.toISOString() ?? null,
    createdBy: toPerson(row.createdBy),
    updatedBy: toPerson(row.updatedBy),
    createdAt: row.createdAt.toISOString(),
    veto,
    vetoIssues: matchVetoIssues(veto, row.format),
    maps: row.maps.map((map) => ({
      id: map.id,
      position: map.position,
      mapSlug: map.mapSlug,
      pickedBy: map.pickedBy,
      startingSide: map.startingSide,
      scoreUs: map.scoreUs,
      scoreThem: map.scoreThem,
      notes: map.notes,
      leetify: map.leetifyGameId
        ? {
            gameId: map.leetifyGameId,
            linkedBy: toPerson(map.leetifyLinkedBy),
            canUnlink: access.canManage || map.leetifyLinkedById === access.auth.user.id,
          }
        : null,
    })),
    participants: row.participants.map((entry) => ({
      member: toMember(entry.member),
      availability: entry.availability,
      availabilityNote: entry.availabilityNote,
      respondedAt: entry.respondedAt?.toISOString() ?? null,
      responsibility: entry.responsibility,
    })),
    prep: row.prepItems.map((item) => {
      const hidden =
        (item.strategy && item.strategy.status !== 'PUBLISHED' && !seesDrafts) ||
        (item.lineup && item.lineup.status !== 'PUBLISHED' && !seesDrafts);
      const refId =
        item.strategy?.id ?? item.lineup?.id ?? item.playbook?.id ?? item.scenario?.id ?? null;
      return {
        id: item.id,
        position: item.position,
        kind: item.kind,
        title: item.title,
        mapSlug: item.mapSlug,
        refId: hidden ? null : refId,
        restricted: Boolean(hidden),
        note: item.note,
      };
    }),
    checklist: extras.checklist,
    comments: extras.comments,
    trainings: row.trainings.map((training) => ({
      id: training.id,
      title: training.title,
      startsAt: training.startsAt.toISOString(),
      status: training.status,
    })),
    canManage: access.canManage,
    myMemberId: access.member.id,
  };
}
