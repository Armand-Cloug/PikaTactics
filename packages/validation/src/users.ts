import { LOCALES } from '@pika-tactics/types';
import { z } from 'zod';
import { safeText } from './common';

export const profileVisibilitySchema = z.enum(['PUBLIC', 'TEAMS', 'PRIVATE']);
export type ProfileVisibility = z.infer<typeof profileVisibilitySchema>;

export const updatePreferencesSchema = z
  .object({
    locale: z.enum(LOCALES).optional(),
    profileVisibility: profileVisibilitySchema.optional(),
    reducedMotion: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'Aucune modification' });
export type UpdatePreferencesInput = z.infer<typeof updatePreferencesSchema>;

export const updateProfileSchema = z
  .object({
    /** Pseudo affiché dans Pika Tactics (indépendant du nom Steam). */
    displayName: safeText(2, 32).nullable().optional(),
    bio: safeText(0, 280).nullable().optional(),
  })
  .strict();
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

/** La suppression exige de ressaisir une phrase fixe : protection contre les clics accidentels. */
export const DELETE_ACCOUNT_CONFIRMATION = 'DELETE';
export const deleteAccountSchema = z
  .object({ confirmation: z.literal(DELETE_ACCOUNT_CONFIRMATION) })
  .strict();
