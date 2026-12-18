import { describe, expect, it } from 'vitest';
import { createPlaybookSchema, updatePlaybookSchema } from './strategies';
import {
  createInvitationSchema,
  createRosterSchema,
  invitationTokenSchema,
  transferOwnershipSchema,
  updateMemberSchema,
  updateRosterSchema,
} from './teams';

const id = (n: number) => `c${String(n).padStart(24, '0')}`;

describe('invitations', () => {
  it('valeurs par défaut : joueur, 72 h, usage unique', () => {
    expect(createInvitationSchema.parse({})).toEqual({
      role: 'PLAYER',
      expiresInHours: 72,
      maxUses: 1,
    });
  });
  it('refuse le rôle propriétaire et les bornes dépassées', () => {
    expect(createInvitationSchema.safeParse({ role: 'OWNER' }).success).toBe(false);
    expect(createInvitationSchema.safeParse({ expiresInHours: 0 }).success).toBe(false);
    expect(createInvitationSchema.safeParse({ expiresInHours: 169 }).success).toBe(false);
    expect(createInvitationSchema.safeParse({ maxUses: 51 }).success).toBe(false);
    expect(createInvitationSchema.safeParse({ steamId64: '123' }).success).toBe(false);
    expect(createInvitationSchema.safeParse({ steamId64: '76561197960287930' }).success).toBe(true);
  });
  it('jeton : 43 caractères base64url exactement', () => {
    expect(invitationTokenSchema.safeParse('a'.repeat(43)).success).toBe(true);
    expect(invitationTokenSchema.safeParse('a'.repeat(42)).success).toBe(false);
    expect(invitationTokenSchema.safeParse(`${'a'.repeat(42)}/`).success).toBe(false);
  });
});

describe('membres et propriété', () => {
  it('refuse une modification vide et les rôles in-game en double', () => {
    expect(updateMemberSchema.safeParse({}).success).toBe(false);
    expect(updateMemberSchema.safeParse({ inGameRoles: ['AWPER', 'AWPER'] }).success).toBe(false);
  });
  it('transfert : membre et confirmation requis', () => {
    expect(transferOwnershipSchema.safeParse({ memberId: id(1) }).success).toBe(false);
    expect(
      transferOwnershipSchema.safeParse({ memberId: id(1), confirmation: 'alpha' }).success,
    ).toBe(true);
  });
});

describe('rosters', () => {
  it('au plus 5 titulaires et des membres uniques', () => {
    const starters = (count: number) =>
      Array.from({ length: count }, (_, n) => ({ memberId: id(n), slot: 'STARTER' as const }));
    expect(createRosterSchema.safeParse({ name: 'Main', members: starters(5) }).success).toBe(true);
    expect(createRosterSchema.safeParse({ name: 'Main', members: starters(6) }).success).toBe(
      false,
    );
    expect(
      updateRosterSchema.safeParse({
        members: [
          { memberId: id(1), slot: 'STARTER' },
          { memberId: id(1), slot: 'STAFF' },
        ],
      }).success,
    ).toBe(false);
  });
  it('nom obligatoire, 40 caractères au plus', () => {
    expect(createRosterSchema.safeParse({ name: '' }).success).toBe(false);
    expect(createRosterSchema.safeParse({ name: 'x'.repeat(41) }).success).toBe(false);
  });
});

describe('playbooks', () => {
  it('nom de 1 à 60 caractères', () => {
    expect(createPlaybookSchema.safeParse({ name: 'Match vs Bravo' }).success).toBe(true);
    expect(createPlaybookSchema.safeParse({ name: '' }).success).toBe(false);
    expect(createPlaybookSchema.safeParse({ name: 'x'.repeat(61) }).success).toBe(false);
  });
  it('stratégies uniques, 100 au plus', () => {
    expect(
      updatePlaybookSchema.safeParse({ items: [{ strategyId: id(1) }, { strategyId: id(1) }] })
        .success,
    ).toBe(false);
    const many = Array.from({ length: 101 }, (_, n) => ({ strategyId: id(n) }));
    expect(updatePlaybookSchema.safeParse({ items: many }).success).toBe(false);
    expect(updatePlaybookSchema.safeParse({ items: many.slice(0, 100) }).success).toBe(true);
  });
});
