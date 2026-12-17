import { describe, expect, it } from 'vitest';
import { isSteamId64, safeText, steamId64Schema } from './common';
import { createTeamSchema, updateMemberSchema } from './teams';
import { deleteAccountSchema, updatePreferencesSchema } from './users';

describe('SteamID64', () => {
  it('accepte la plage des comptes individuels', () => {
    expect(isSteamId64('76561197960265729')).toBe(true);
    expect(isSteamId64('76561198000000000')).toBe(true);
    expect(isSteamId64('76561202255233023')).toBe(true);
  });
  it('refuse hors plage, mauvais format ou nombre', () => {
    expect(isSteamId64('76561197960265728')).toBe(false);
    expect(isSteamId64('76561202255233024')).toBe(false);
    expect(isSteamId64('7656119796026572')).toBe(false);
    expect(isSteamId64('7656119796026572a')).toBe(false);
    expect(steamId64Schema.safeParse(76561198000000000).success).toBe(false);
  });
});

describe('safeText', () => {
  it('normalise et refuse les caractères de contrôle', () => {
    expect(safeText(1, 10).parse('  Pika  ')).toBe('Pika');
    expect(safeText(1, 10).safeParse('a\u0000b').success).toBe(false);
    expect(safeText(2, 10).safeParse(' a ').success).toBe(false);
  });
});

describe('schémas métier', () => {
  it('valide la création d’équipe', () => {
    expect(
      createTeamSchema.safeParse({ name: 'Pika Esport', slug: 'pika-esport', tag: 'PIKA' }).success,
    ).toBe(true);
    expect(createTeamSchema.safeParse({ name: 'X', slug: 'Bad Slug' }).success).toBe(false);
    expect(createTeamSchema.safeParse({ name: 'Pika', slug: 'pika', role: 'OWNER' }).success).toBe(
      false,
    );
  });
  it('interdit d’attribuer OWNER par simple modification de membre', () => {
    expect(updateMemberSchema.safeParse({ role: 'OWNER' }).success).toBe(false);
    expect(updateMemberSchema.safeParse({ role: 'COACH', inGameRoles: ['AWPER'] }).success).toBe(
      true,
    );
  });
  it('préférences : au moins un champ, langues supportées uniquement', () => {
    expect(updatePreferencesSchema.safeParse({}).success).toBe(false);
    expect(updatePreferencesSchema.safeParse({ locale: 'de' }).success).toBe(false);
    expect(updatePreferencesSchema.safeParse({ locale: 'en' }).success).toBe(true);
  });
  it('suppression : confirmation exacte requise', () => {
    expect(deleteAccountSchema.safeParse({ confirmation: 'delete' }).success).toBe(false);
    expect(deleteAccountSchema.safeParse({ confirmation: 'DELETE' }).success).toBe(true);
  });
});
