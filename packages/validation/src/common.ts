import { z } from 'zod';

/**
 * SteamID64 : toujours une chaîne (les entiers JS perdent la précision au-delà
 * de 2^53). Comptes individuels de l'univers public : base 76561197960265728
 * + identifiant de compte 32 bits (> 0). Vérification par BigInt.
 */
const STEAM_INDIVIDUAL_BASE = 76561197960265728n;
const STEAM_ACCOUNT_ID_MAX = 0xffffffffn;

export function isSteamId64(value: string): boolean {
  if (!/^\d{17}$/.test(value)) return false;
  const accountId = BigInt(value) - STEAM_INDIVIDUAL_BASE;
  return accountId > 0n && accountId <= STEAM_ACCOUNT_ID_MAX;
}

export const steamId64Schema = z.string().refine(isSteamId64, { message: 'SteamID64 invalide' });

/** Identifiants internes (cuid2 générés par Prisma `@default(cuid(2))`). */
export const idSchema = z.string().regex(/^[a-z0-9]{20,32}$/, 'Identifiant invalide');

export const slugSchema = z
  .string()
  .min(2)
  .max(48)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug invalide');

/** Texte saisi par l'utilisateur : normalisé, sans caractères de contrôle. */
export function safeText(min: number, max: number) {
  return z
    .string()
    .transform((value) => value.normalize('NFC').trim())
    .pipe(
      z
        .string()
        .min(min)
        .max(max)
        // eslint-disable-next-line no-control-regex
        .refine((value) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value), {
          message: 'Caractères de contrôle interdits',
        }),
    );
}

export const paginationSchema = z.object({
  cursor: idSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type Pagination = z.infer<typeof paginationSchema>;
