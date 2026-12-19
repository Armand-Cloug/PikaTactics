import { LOCALES, PLATFORM_PERMISSIONS, PLATFORM_ROLES } from '@pika-tactics/types';
import { z } from 'zod';

export const userSummarySchema = z.object({
  id: z.string(),
  steamId64: z.string(),
  name: z.string(),
  avatarUrl: z.string().nullable(),
});

export const currentUserSchema = userSummarySchema.extend({
  displayName: z.string().nullable(),
  personaName: z.string().nullable(),
  bio: z.string().nullable(),
  platformRole: z.enum(PLATFORM_ROLES),
  permissions: z.array(z.enum(PLATFORM_PERMISSIONS)),
  createdAt: z.iso.datetime(),
  preferences: z.object({
    locale: z.enum(LOCALES),
    profileVisibility: z.enum(['PUBLIC', 'TEAMS', 'PRIVATE']),
    reducedMotion: z.boolean(),
    shareLeetifyWithTeams: z.boolean(),
    timeZone: z.string(),
  }),
});
export type CurrentUser = z.infer<typeof currentUserSchema>;

/** Nom affiché : pseudo Pika Tactics, puis nom Steam, puis SteamID64. */
export function displayNameOf(user: {
  displayName: string | null;
  personaName: string | null;
  steamId64: string;
}): string {
  return user.displayName ?? user.personaName ?? user.steamId64;
}
