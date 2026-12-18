import { IN_GAME_ROLES, TEAM_ROLES } from '@pika-tactics/types';
import { z } from 'zod';
import { idSchema, safeText, slugSchema, steamId64Schema } from './common';

export const teamTagSchema = z
  .string()
  .trim()
  .min(1)
  .max(6)
  .regex(/^[A-Za-z0-9]+$/, 'Tag alphanumérique');

export const createTeamSchema = z
  .object({
    name: safeText(2, 48),
    slug: slugSchema,
    tag: teamTagSchema.optional(),
    description: safeText(0, 500).optional(),
  })
  .strict();
export type CreateTeamInput = z.infer<typeof createTeamSchema>;

export const updateTeamSchema = z
  .object({
    name: safeText(2, 48).optional(),
    tag: teamTagSchema.nullable().optional(),
    description: safeText(0, 500).nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'Aucune modification' });
export type UpdateTeamInput = z.infer<typeof updateTeamSchema>;

export const teamRoleSchema = z.enum(TEAM_ROLES);
export const inGameRoleSchema = z.enum(IN_GAME_ROLES);

export const updateMemberSchema = z
  .object({
    role: teamRoleSchema.exclude(['OWNER']).optional(),
    inGameRoles: z
      .array(inGameRoleSchema)
      .max(IN_GAME_ROLES.length)
      .refine((roles) => new Set(roles).size === roles.length, 'Rôle en double')
      .optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'Aucune modification' });
export type UpdateMemberInput = z.infer<typeof updateMemberSchema>;

/** Limites d'équipe (v0.4). */
export const TEAM_LIMITS = {
  members: 50,
  activeInvitations: 20,
  rosters: 5,
  rosterMembers: 12,
  starters: 5,
} as const;

export const transferOwnershipSchema = z
  .object({
    memberId: idSchema,
    /** Identifiant (slug) de l'équipe, saisi pour confirmer. */
    confirmation: z.string().max(48),
  })
  .strict();

/** Jeton d'invitation : 32 octets aléatoires en base64url (43 caractères). */
export const invitationTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Invitation invalide');

export const createInvitationSchema = z
  .object({
    role: teamRoleSchema.exclude(['OWNER']).default('PLAYER'),
    /** Durée de validité : 1 h à 7 jours. */
    expiresInHours: z.number().int().min(1).max(168).default(72),
    maxUses: z.number().int().min(1).max(TEAM_LIMITS.members).default(1),
    steamId64: steamId64Schema.optional(),
  })
  .strict();
export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;

export const invitationTokenBodySchema = z.object({ token: invitationTokenSchema }).strict();

export const ROSTER_SLOTS = ['STARTER', 'SUBSTITUTE', 'STAFF'] as const;
export type RosterSlot = (typeof ROSTER_SLOTS)[number];

const rosterMembersSchema = z
  .array(z.object({ memberId: idSchema, slot: z.enum(ROSTER_SLOTS) }).strict())
  .max(TEAM_LIMITS.rosterMembers)
  .refine(
    (members) => new Set(members.map((member) => member.memberId)).size === members.length,
    'Membre en double',
  )
  .refine(
    (members) =>
      members.filter((member) => member.slot === 'STARTER').length <= TEAM_LIMITS.starters,
    `${TEAM_LIMITS.starters} titulaires au plus`,
  );

export const createRosterSchema = z
  .object({
    name: safeText(1, 40),
    description: safeText(0, 200).optional(),
    members: rosterMembersSchema.default([]),
  })
  .strict();
export type CreateRosterInput = z.infer<typeof createRosterSchema>;

export const updateRosterSchema = z
  .object({
    name: safeText(1, 40).optional(),
    description: safeText(0, 200).nullable().optional(),
    members: rosterMembersSchema.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'Aucune modification' });
export type UpdateRosterInput = z.infer<typeof updateRosterSchema>;
