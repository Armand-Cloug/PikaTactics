import type { Prisma } from '@pika-tactics/database';
import { teamRoleHas } from '@pika-tactics/types';
import {
  ATTENDANCES,
  AVAILABILITIES,
  EXERCISE_CATEGORIES,
  TRAINING_ITEM_KINDS,
  TRAINING_ITEM_STATUSES,
  TRAINING_KINDS,
  TRAINING_STATUSES,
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
import { memberSchema, memberUserSelect, toMember } from '../teams/teams.routes';

export const sessionSummarySchema = z.object({
  id: z.string(),
  team: teamRefSchema,
  kind: z.enum(TRAINING_KINDS),
  title: z.string(),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  durationMinutes: z.number().int(),
  opponent: z.string().nullable(),
  location: z.string().nullable(),
  status: z.enum(TRAINING_STATUSES),
  match: z
    .object({ id: z.string(), opponentName: z.string(), scheduledAt: z.iso.datetime() })
    .nullable(),
  availability: availabilityCountsSchema,
  items: z.object({ total: z.number().int(), done: z.number().int() }),
  /** Réponse du demandeur ; null s'il n'est pas convoqué. */
  myAvailability: z.enum(AVAILABILITIES).nullable(),
  updatedAt: z.iso.datetime(),
});
export type SessionSummary = z.infer<typeof sessionSummarySchema>;

export const sessionSummaryInclude = {
  team: { select: { slug: true, name: true, tag: true } },
  participants: { select: { memberId: true, availability: true } },
  items: { select: { status: true } },
  match: { select: { id: true, opponentName: true, scheduledAt: true } },
} satisfies Prisma.TrainingSessionInclude;

type SummaryRow = Prisma.TrainingSessionGetPayload<{ include: typeof sessionSummaryInclude }>;

export function toSessionSummary(row: SummaryRow, viewerMemberId: string | null): SessionSummary {
  const mine = row.participants.find((entry) => entry.memberId === viewerMemberId);
  return {
    id: row.id,
    team: toTeamRef(row.team),
    kind: row.kind,
    title: row.title,
    startsAt: row.startsAt.toISOString(),
    endsAt: new Date(row.startsAt.getTime() + row.durationMinutes * 60_000).toISOString(),
    durationMinutes: row.durationMinutes,
    opponent: row.opponent,
    location: row.location,
    status: row.status,
    match: row.match
      ? {
          id: row.match.id,
          opponentName: row.match.opponentName,
          scheduledAt: row.match.scheduledAt.toISOString(),
        }
      : null,
    availability: availabilityCounts(row.participants),
    items: {
      total: row.items.length,
      done: row.items.filter((item) => item.status === 'DONE').length,
    },
    myAvailability: mine?.availability ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

const refSchema = z.object({ id: z.string(), title: z.string() });

export const trainingItemSchema = z.object({
  id: z.string(),
  position: z.number().int(),
  kind: z.enum(TRAINING_ITEM_KINDS),
  title: z.string(),
  /** Ressource liée ; null si supprimée ou brouillon non visible du demandeur. */
  strategy: refSchema.extend({ mapSlug: z.string(), side: z.enum(['T', 'CT']) }).nullable(),
  lineup: refSchema.extend({ mapSlug: z.string(), grenade: z.string() }).nullable(),
  playbook: refSchema.nullable(),
  exercise: refSchema.extend({ category: z.enum(EXERCISE_CATEGORIES) }).nullable(),
  /** La ressource existe mais n'est pas visible du demandeur (brouillon). */
  restricted: z.boolean(),
  durationMinutes: z.number().int().nullable(),
  instructions: z.string().nullable(),
  status: z.enum(TRAINING_ITEM_STATUSES),
  rating: z.number().int().nullable(),
  ratingNote: z.string().nullable(),
});

export const trainingParticipantSchema = z.object({
  member: memberSchema,
  availability: z.enum(AVAILABILITIES),
  availabilityNote: z.string().nullable(),
  respondedAt: z.iso.datetime().nullable(),
  /** Présence et évaluation : visibles du participant et de l'encadrement seulement. */
  evaluation: z
    .object({
      attendance: z.enum(ATTENDANCES).nullable(),
      rating: z.number().int().nullable(),
      feedback: z.string().nullable(),
      evaluatedAt: z.iso.datetime().nullable(),
      evaluatedBy: personSchema.nullable(),
    })
    .nullable(),
});

export const sessionDetailSchema = sessionSummarySchema.extend({
  goals: z.string().nullable(),
  notes: z.string().nullable(),
  report: z.string().nullable(),
  reportedAt: z.iso.datetime().nullable(),
  createdBy: personSchema.nullable(),
  updatedBy: personSchema.nullable(),
  createdAt: z.iso.datetime(),
  items: z.object({ total: z.number().int(), done: z.number().int() }),
  plan: z.array(trainingItemSchema),
  participants: z.array(trainingParticipantSchema),
  checklist: z.array(checklistItemSchema),
  comments: z.array(eventCommentViewSchema),
  canManage: z.boolean(),
  myMemberId: z.string(),
});
export type SessionDetail = z.infer<typeof sessionDetailSchema>;

export const sessionDetailInclude = {
  ...sessionSummaryInclude,
  createdBy: { select: personSelect },
  updatedBy: { select: personSelect },
  participants: {
    include: {
      member: { include: { user: { select: memberUserSelect } } },
      evaluatedBy: { select: personSelect },
    },
    orderBy: { member: { joinedAt: 'asc' } },
  },
  items: {
    orderBy: { position: 'asc' },
    include: {
      strategy: { select: { id: true, title: true, mapSlug: true, side: true, status: true } },
      lineup: { select: { id: true, title: true, mapSlug: true, grenade: true, status: true } },
      playbook: { select: { id: true, name: true } },
      exercise: { select: { id: true, title: true, category: true } },
    },
  },
} satisfies Prisma.TrainingSessionInclude;

export type DetailRow = Prisma.TrainingSessionGetPayload<{ include: typeof sessionDetailInclude }>;

export function toSessionDetail(
  row: DetailRow,
  access: EventAccess,
  extras: {
    checklist: z.infer<typeof checklistItemSchema>[];
    comments: z.infer<typeof eventCommentViewSchema>[];
  },
): SessionDetail {
  const seesDrafts = teamRoleHas(access.member.role, 'team.strategies.edit');
  const summary = toSessionSummary(
    {
      ...row,
      participants: row.participants.map((entry) => ({
        memberId: entry.memberId,
        availability: entry.availability,
      })),
      items: row.items.map((item) => ({ status: item.status })),
    },
    access.member.id,
  );
  return {
    ...summary,
    goals: row.goals,
    notes: row.notes,
    report: row.report,
    reportedAt: row.reportedAt?.toISOString() ?? null,
    createdBy: toPerson(row.createdBy),
    updatedBy: toPerson(row.updatedBy),
    createdAt: row.createdAt.toISOString(),
    plan: row.items.map((item) => {
      const strategyVisible = item.strategy && (seesDrafts || item.strategy.status === 'PUBLISHED');
      const lineupVisible = item.lineup && (seesDrafts || item.lineup.status === 'PUBLISHED');
      return {
        id: item.id,
        position: item.position,
        kind: item.kind,
        title: item.title,
        strategy:
          strategyVisible && item.strategy
            ? {
                id: item.strategy.id,
                title: item.strategy.title,
                mapSlug: item.strategy.mapSlug,
                side: item.strategy.side,
              }
            : null,
        lineup:
          lineupVisible && item.lineup
            ? {
                id: item.lineup.id,
                title: item.lineup.title,
                mapSlug: item.lineup.mapSlug,
                grenade: item.lineup.grenade,
              }
            : null,
        playbook: item.playbook ? { id: item.playbook.id, title: item.playbook.name } : null,
        exercise: item.exercise
          ? { id: item.exercise.id, title: item.exercise.title, category: item.exercise.category }
          : null,
        restricted: Boolean((item.strategy && !strategyVisible) || (item.lineup && !lineupVisible)),
        durationMinutes: item.durationMinutes,
        instructions: item.instructions,
        status: item.status,
        rating: item.rating,
        ratingNote: item.ratingNote,
      };
    }),
    participants: row.participants.map((entry) => {
      const visible = access.canManage || entry.memberId === access.member.id;
      return {
        member: toMember(entry.member),
        availability: entry.availability,
        availabilityNote: entry.availabilityNote,
        respondedAt: entry.respondedAt?.toISOString() ?? null,
        evaluation: visible
          ? {
              attendance: entry.attendance,
              rating: entry.rating,
              feedback: entry.feedback,
              evaluatedAt: entry.evaluatedAt?.toISOString() ?? null,
              evaluatedBy: toPerson(entry.evaluatedBy),
            }
          : null,
      };
    }),
    checklist: extras.checklist,
    comments: extras.comments,
    canManage: access.canManage,
    myMemberId: access.member.id,
  };
}
