import { IN_GAME_ROLES, TEAM_ROLES } from '@pika-tactics/types';
import { z } from 'zod';
import { safeText, slugSchema } from './common';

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
    inGameRoles: z.array(inGameRoleSchema).max(IN_GAME_ROLES.length).optional(),
  })
  .strict();
export type UpdateMemberInput = z.infer<typeof updateMemberSchema>;
