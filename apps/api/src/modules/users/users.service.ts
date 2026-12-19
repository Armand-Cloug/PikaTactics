import { platformPermissionsFor } from '@pika-tactics/types';
import {
  DEFAULT_TIME_ZONE,
  type UpdatePreferencesInput,
  type UpdateProfileInput,
} from '@pika-tactics/validation';
import type { Database } from '@pika-tactics/database';
import { conflict, notFound } from '../../lib/errors';
import { writeAudit } from '../../lib/audit';
import { detachUserFromCommunity } from '../community/community.service';
import { mediaKeysOf } from '../lineups/lineups.service';
import { displayNameOf, type CurrentUser } from './users.schemas';

export async function getCurrentUser(db: Database, userId: string): Promise<CurrentUser> {
  const user = await db.user.findUnique({ where: { id: userId }, include: { preference: true } });
  if (!user) throw notFound('Utilisateur introuvable');
  return {
    id: user.id,
    steamId64: user.steamId64,
    name: displayNameOf(user),
    avatarUrl: user.avatarUrl,
    displayName: user.displayName,
    personaName: user.personaName,
    bio: user.bio,
    platformRole: user.platformRole,
    permissions: platformPermissionsFor(user.platformRole),
    createdAt: user.createdAt.toISOString(),
    preferences: {
      locale: user.preference?.locale ?? 'fr',
      profileVisibility: user.preference?.profileVisibility ?? 'TEAMS',
      reducedMotion: user.preference?.reducedMotion ?? false,
      shareLeetifyWithTeams: user.preference?.shareLeetifyWithTeams ?? false,
      timeZone: user.preference?.timeZone ?? DEFAULT_TIME_ZONE,
    },
  };
}

export async function updateProfile(
  db: Database,
  userId: string,
  input: UpdateProfileInput,
  requestId: string,
): Promise<void> {
  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: {
        ...(input.displayName !== undefined ? { displayName: input.displayName || null } : {}),
        ...(input.bio !== undefined ? { bio: input.bio || null } : {}),
      },
    });
    await writeAudit(tx, {
      actorId: userId,
      action: 'user.profile.update',
      targetType: 'user',
      targetId: userId,
      metadata: { fields: Object.keys(input) },
      requestId,
    });
  });
}

export async function updatePreferences(
  db: Database,
  userId: string,
  input: UpdatePreferencesInput,
  requestId?: string,
): Promise<void> {
  await db.$transaction(async (tx) => {
    const before = await tx.userPreference.findUnique({ where: { userId } });
    await tx.userPreference.upsert({
      where: { userId },
      create: { userId, ...input },
      update: input,
    });
    // Consentement au partage des statistiques Leetify : journalisé.
    if (
      input.shareLeetifyWithTeams !== undefined &&
      input.shareLeetifyWithTeams !== (before?.shareLeetifyWithTeams ?? false)
    ) {
      await writeAudit(tx, {
        actorId: userId,
        action: 'user.analytics.sharing',
        targetType: 'user',
        targetId: userId,
        metadata: { shareLeetifyWithTeams: input.shareLeetifyWithTeams },
        requestId,
      });
    }
  });
}

/**
 * Export RGPD : toutes les données propres à l'utilisateur, sans jeton ni
 * empreinte de session, ni donnée d'autres utilisateurs.
 */
export async function exportUserData(db: Database, userId: string) {
  const user = await db.user.findUnique({
    where: { id: userId },
    include: {
      preference: true,
      sessions: {
        select: {
          id: true,
          userAgent: true,
          createdAt: true,
          lastSeenAt: true,
          expiresAt: true,
          revokedAt: true,
        },
      },
      memberships: {
        select: {
          role: true,
          inGameRoles: true,
          joinedAt: true,
          team: { select: { slug: true, name: true } },
          // Training & Match Center (v0.8) : réponses, présences, évaluations reçues, objectifs.
          trainingParticipations: {
            select: {
              availability: true,
              availabilityNote: true,
              respondedAt: true,
              attendance: true,
              rating: true,
              feedback: true,
              evaluatedAt: true,
              session: { select: { id: true, title: true, startsAt: true } },
            },
          },
          matchParticipations: {
            select: {
              availability: true,
              availabilityNote: true,
              respondedAt: true,
              responsibility: true,
              match: { select: { id: true, opponentName: true, scheduledAt: true } },
            },
          },
          objectives: {
            select: {
              title: true,
              description: true,
              measure: true,
              unit: true,
              baseline: true,
              target: true,
              dueDate: true,
              status: true,
              leetifyMetric: true,
              createdAt: true,
              checkpoints: { select: { value: true, note: true, recordedOn: true } },
            },
          },
        },
      },
      auditLogs: {
        select: { action: true, targetType: true, targetId: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 1000,
      },
      // Stratégies personnelles complètes ; celles d'équipe appartiennent à
      // l'équipe et ne sont listées que par titre.
      personalStrategies: {
        select: {
          id: true,
          title: true,
          description: true,
          mapSlug: true,
          side: true,
          status: true,
          tags: true,
          document: true,
          createdAt: true,
          updatedAt: true,
          // Historique : métadonnées des versions (les documents restent dans l'application).
          versions: {
            select: { number: true, name: true, automatic: true, createdAt: true },
            orderBy: { number: 'asc' },
          },
        },
      },
      authoredStrategies: {
        where: { teamId: { not: null } },
        select: { id: true, title: true, createdAt: true, team: { select: { slug: true } } },
      },
      // Playbooks personnels (v0.4) : nom, description et stratégies référencées.
      playbooks: {
        select: {
          id: true,
          name: true,
          description: true,
          createdAt: true,
          updatedAt: true,
          items: {
            select: { strategyId: true, position: true, note: true },
            orderBy: { position: 'asc' },
          },
          lineups: {
            select: { lineupId: true, position: true, note: true },
            orderBy: { position: 'asc' },
          },
        },
      },
      // Invitations d'équipe créées (sans jeton : seule une empreinte existe).
      teamInvitations: {
        select: {
          role: true,
          maxUses: true,
          uses: true,
          expiresAt: true,
          createdAt: true,
          team: { select: { slug: true } },
        },
      },
      // Lineups personnelles (v0.5), avec les métadonnées de leurs captures
      // (fichiers téléchargeables depuis l'application) ; celles d'équipe sont
      // listées par titre.
      personalLineups: {
        select: {
          id: true,
          title: true,
          description: true,
          mapSlug: true,
          mapVersion: true,
          side: true,
          grenade: true,
          status: true,
          difficulty: true,
          movement: true,
          click: true,
          throwX: true,
          throwY: true,
          throwFloor: true,
          landX: true,
          landY: true,
          landFloor: true,
          throwSpot: true,
          aim: true,
          instructions: true,
          setpos: true,
          videoUrl: true,
          tags: true,
          verification: true,
          verifiedAt: true,
          verificationNote: true,
          createdAt: true,
          updatedAt: true,
          media: {
            select: {
              id: true,
              kind: true,
              caption: true,
              mime: true,
              bytes: true,
              createdAt: true,
            },
            orderBy: { position: 'asc' },
          },
        },
      },
      authoredLineups: {
        where: { teamId: { not: null } },
        select: { id: true, title: true, createdAt: true, team: { select: { slug: true } } },
      },
      lineupFavorites: { select: { lineupId: true, createdAt: true } },
      // Scénarios économiques personnels (v0.6) complets ; ceux d'équipe par titre.
      personalScenarios: {
        select: {
          id: true,
          title: true,
          description: true,
          strategyId: true,
          document: true,
          createdAt: true,
          updatedAt: true,
          ruleSet: { select: { version: true } },
        },
      },
      authoredScenarios: {
        where: { teamId: { not: null } },
        select: { id: true, title: true, createdAt: true, team: { select: { slug: true } } },
      },
      // Commentaires sur les séances et les matchs (v0.8).
      eventComments: {
        select: {
          trainingSessionId: true,
          matchId: true,
          body: true,
          createdAt: true,
          updatedAt: true,
        },
      },
      // Community Hub (v0.9) : publications (instantané compris), notes, favoris,
      // commentaires, copies et signalements envoyés.
      publications: {
        select: {
          id: true,
          kind: true,
          visibility: true,
          status: true,
          title: true,
          summary: true,
          tags: true,
          language: true,
          snapshot: true,
          contentVersion: true,
          hiddenReason: true,
          publishedAt: true,
          contentUpdatedAt: true,
          team: { select: { slug: true } },
          media: { select: { id: true, caption: true, mime: true, bytes: true } },
        },
      },
      communityRatings: { select: { publicationId: true, value: true, createdAt: true } },
      communityFavorites: { select: { publicationId: true, createdAt: true } },
      communityComments: {
        select: {
          publicationId: true,
          parentId: true,
          body: true,
          status: true,
          hiddenReason: true,
          createdAt: true,
          editedAt: true,
        },
      },
      communityCopies: {
        select: {
          publicationId: true,
          kind: true,
          targetId: true,
          sourceTitle: true,
          sourceVersion: true,
          createdAt: true,
        },
      },
      reportsSent: {
        select: {
          targetType: true,
          reason: true,
          details: true,
          status: true,
          createdAt: true,
          resolvedAt: true,
        },
      },
      // Academy (v0.9) : quiz personnels complets, quiz d'équipe par titre, exercices et réponses.
      personalQuizzes: {
        select: {
          id: true,
          title: true,
          description: true,
          theme: true,
          difficulty: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          questions: {
            select: { position: true, type: true, prompt: true, explanation: true, data: true },
            orderBy: { position: 'asc' },
          },
        },
      },
      authoredQuizzes: {
        where: { teamId: { not: null } },
        select: { id: true, title: true, createdAt: true, team: { select: { slug: true } } },
      },
      quizAttempts: {
        select: {
          id: true,
          mode: true,
          title: true,
          theme: true,
          difficulty: true,
          questionCount: true,
          correctCount: true,
          score: true,
          startedAt: true,
          completedAt: true,
          answers: {
            select: {
              position: true,
              type: true,
              prompt: true,
              answer: true,
              correct: true,
              score: true,
              answeredAt: true,
            },
            orderBy: { position: 'asc' },
          },
        },
      },
      // Commentaires écrits (v0.4) : texte et repères.
      strategyComments: {
        select: {
          strategyId: true,
          parentId: true,
          body: true,
          phaseId: true,
          elementId: true,
          createdAt: true,
          updatedAt: true,
        },
      },
    },
  });
  if (!user) throw notFound('Utilisateur introuvable');
  return {
    exportedAt: new Date().toISOString(),
    format: 'pika-tactics.user-export.v1',
    note: 'Les données Leetify ne sont pas stockées par Pika Tactics et ne figurent donc pas dans cet export.',
    user,
  };
}

/**
 * Suppression du compte. Refusée tant que l'utilisateur possède une équipe
 * comptant d'autres membres (transfert de propriété requis) ; les équipes
 * dont il est l'unique membre sont supprimées. Les journaux d'audit sont
 * conservés et anonymisés (actorId → NULL par contrainte SET NULL).
 * Renvoie les fichiers de captures à supprimer (lineups supprimées en cascade,
 * publications personnelles et des équipes supprimées).
 */
export async function deleteAccount(
  db: Database,
  userId: string,
  requestId: string,
): Promise<string[]> {
  return db.$transaction(async (tx) => {
    const owned = await tx.teamMember.findMany({
      where: { userId, role: 'OWNER' },
      select: {
        teamId: true,
        team: { select: { slug: true, _count: { select: { members: true } } } },
      },
    });
    const blocking = owned.filter((membership) => membership.team._count.members > 1);
    if (blocking.length > 0) {
      throw conflict('Transférez ou supprimez vos équipes avant de supprimer votre compte', {
        teams: blocking.map((membership) => membership.team.slug),
      });
    }
    const teamIds = owned.map((membership) => membership.teamId);
    const mediaKeys = await mediaKeysOf(tx, {
      OR: [{ ownerId: userId }, { teamId: { in: teamIds } }],
    });
    // Community Hub (v0.9) : publications personnelles, compteurs, captures publiées.
    mediaKeys.push(...(await detachUserFromCommunity(tx, userId, teamIds)));
    await tx.team.deleteMany({ where: { id: { in: teamIds } } });
    await writeAudit(tx, {
      actorId: userId,
      action: 'user.delete',
      targetType: 'user',
      targetId: userId,
      metadata: { deletedTeams: owned.length },
      requestId,
    });
    await tx.user.delete({ where: { id: userId } });
    return mediaKeys;
  });
}
