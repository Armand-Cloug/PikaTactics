import type { Prisma } from '@pika-tactics/database';
import {
  LINEUP_LIMITS,
  PLAYBOOK_LIMITS,
  QUIZ_LIMITS,
  TRAINING_LIMITS,
  type DuplicatePublicationInput,
  type PublicationKind,
  type LineupSnapshot,
  type PublicationSnapshot,
  type StrategySnapshot,
} from '@pika-tactics/validation';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AssetStore } from '../../lib/asset-store';
import { writeAudit } from '../../lib/audit';
import { ApiError, conflict } from '../../lib/errors';
import { requireTeamPermission } from '../../middleware/guards';
import type { AuthContext } from '../auth/sessions.service';
import { removeMediaFiles } from '../lineups/lineups.service';
import { findUsableMap } from '../maps/maps.service';
import { MAX_PERSONAL_STRATEGIES, MAX_TEAM_STRATEGIES } from '../strategies/strategies.service';
import type { PublicationAccess } from './community.service';

/**
 * Duplication d'une publication (ADR 0021) : copie **indépendante** en
 * brouillon dans l'espace personnel ou une équipe où l'utilisateur peut créer.
 * Quotas de l'espace appliqués, captures recopiées sous de nouvelles clés,
 * provenance enregistrée dans `community_copies`.
 */

type Scope = { teamId: string } | { ownerId: string };

export interface CopyResult {
  kind: PublicationKind;
  id: string;
  /** Lien de la ressource créée dans l'application. */
  path: string;
}

/** Fichiers d'une publication copiés pour une lineup (clé d'origine → nouvelle clé). */
interface MediaCopy {
  publicationMediaId: string;
  key: string;
  mime: string;
  width: number;
  height: number;
  bytes: number;
}

async function resolveScope(
  app: FastifyInstance,
  request: FastifyRequest,
  auth: AuthContext,
  kind: PublicationKind,
  target: DuplicatePublicationInput['target'],
): Promise<Scope> {
  const permission =
    kind === 'EXERCISE' || kind === 'QUIZ' ? 'team.training.manage' : 'team.strategies.edit';
  if (target.kind === 'personal') {
    if (kind === 'EXERCISE') {
      throw new ApiError(
        'VALIDATION_FAILED',
        'Un exercice appartient à la bibliothèque d’une équipe : choisissez une équipe',
      );
    }
    return { ownerId: auth.user.id };
  }
  const { membership } = await requireTeamPermission(app, request, target.slug, permission);
  return { teamId: membership.teamId };
}

async function assertMaps(app: FastifyInstance, slugs: Iterable<string>, lowerNeeded: Set<string>) {
  const missing: string[] = [];
  for (const slug of new Set(slugs)) {
    const map = await findUsableMap(app.db, slug);
    if (!map) missing.push(slug);
    else if (lowerNeeded.has(slug) && !map.lower) missing.push(`${slug} (étage inférieur)`);
  }
  if (missing.length > 0) {
    throw conflict('Carte indisponible sur la plateforme', { maps: missing });
  }
}

function lowerMaps(lineups: readonly LineupSnapshot[]): Set<string> {
  return new Set(
    lineups
      .filter((lineup) => lineup.throw.floor === 'LOWER' || lineup.landing.floor === 'LOWER')
      .map((lineup) => lineup.mapSlug),
  );
}

function strategyData(snapshot: StrategySnapshot, scope: Scope, userId: string, title?: string) {
  return {
    ...scope,
    authorId: userId,
    updatedById: userId,
    title: title ?? snapshot.title,
    description: snapshot.description,
    mapSlug: snapshot.mapSlug,
    side: snapshot.side,
    tags: snapshot.tags,
    document: snapshot.document,
  } satisfies Prisma.StrategyUncheckedCreateInput;
}

function lineupData(
  snapshot: LineupSnapshot,
  scope: Scope,
  userId: string,
  media: Map<string, MediaCopy>,
  title?: string,
) {
  return {
    ...scope,
    authorId: userId,
    updatedById: userId,
    title: title ?? snapshot.title,
    description: snapshot.description,
    mapSlug: snapshot.mapSlug,
    mapVersion: snapshot.mapVersion,
    side: snapshot.side,
    grenade: snapshot.grenade,
    difficulty: snapshot.difficulty,
    movement: snapshot.movement,
    click: snapshot.click,
    throwX: snapshot.throw.x,
    throwY: snapshot.throw.y,
    throwFloor: snapshot.throw.floor,
    landX: snapshot.landing.x,
    landY: snapshot.landing.y,
    landFloor: snapshot.landing.floor,
    throwSpot: snapshot.throwSpot,
    aim: snapshot.aim,
    instructions: snapshot.instructions,
    setpos: snapshot.setpos,
    videoUrl: snapshot.videoUrl,
    tags: snapshot.tags,
    media: {
      create: snapshot.media.flatMap((item, position) => {
        const copy = media.get(item.id);
        return copy
          ? [
              {
                key: copy.key,
                mime: copy.mime,
                width: copy.width,
                height: copy.height,
                bytes: copy.bytes,
                kind: item.kind,
                caption: item.caption,
                position,
                uploadedById: userId,
              },
            ]
          : [];
      }),
    },
  } satisfies Prisma.LineupUncheckedCreateInput;
}

async function countOrThrow(
  current: number,
  added: number,
  max: number,
  label: string,
): Promise<void> {
  if (current + added > max) throw conflict(`Limite de ${max} ${label} atteinte`);
}

export async function duplicatePublication(
  app: FastifyInstance,
  request: FastifyRequest,
  auth: AuthContext,
  access: PublicationAccess,
  snapshot: PublicationSnapshot,
  store: AssetStore,
  body: DuplicatePublicationInput,
): Promise<CopyResult> {
  const { row } = access;
  const scope = await resolveScope(app, request, auth, row.kind, body.target);
  const userId = auth.user.id;
  const lineups: LineupSnapshot[] =
    snapshot.kind === 'LINEUP'
      ? [snapshot.lineup]
      : snapshot.kind === 'PLAYBOOK'
        ? snapshot.playbook.lineups.map((item) => item.lineup)
        : [];
  const strategies: StrategySnapshot[] =
    snapshot.kind === 'STRATEGY'
      ? [snapshot.strategy]
      : snapshot.kind === 'PLAYBOOK'
        ? snapshot.playbook.strategies.map((item) => item.strategy)
        : [];
  await assertMaps(
    app,
    [...strategies.map((item) => item.mapSlug), ...lineups.map((item) => item.mapSlug)],
    lowerMaps(lineups),
  );

  // Captures : copiées avant la transaction, retirées si elle échoue.
  const sources = await app.db.communityMedia.findMany({ where: { publicationId: row.id } });
  const mediaBytes = sources.reduce((sum, media) => sum + media.bytes, 0);
  if (mediaBytes > 0) {
    const used = await app.db.lineupMedia.aggregate({
      where: { lineup: scope },
      _sum: { bytes: true },
    });
    const limit = 'teamId' in scope ? LINEUP_LIMITS.storage.team : LINEUP_LIMITS.storage.personal;
    if ((used._sum.bytes ?? 0) + mediaBytes > limit) {
      throw conflict('Espace de stockage des captures plein');
    }
  }
  const copies = new Map<string, MediaCopy>();
  try {
    for (const media of sources) {
      const content = await store.readAll(media.key);
      copies.set(media.id, {
        publicationMediaId: media.id,
        key: await store.putUnique(content, media.key.split('.').pop() ?? 'png'),
        mime: media.mime,
        width: media.width,
        height: media.height,
        bytes: media.bytes,
      });
    }
    return await app.db.$transaction(async (tx) => {
      const result = await createCopy(tx, snapshot, scope, userId, copies, body.title);
      const previous = await tx.communityCopy.count({
        where: { publicationId: row.id, userId },
      });
      await tx.communityCopy.create({
        data: {
          publicationId: row.id,
          userId,
          kind: row.kind,
          targetId: result.id,
          teamId: 'teamId' in scope ? scope.teamId : null,
          sourceTitle: row.title,
          sourceVersion: row.contentVersion,
        },
      });
      if (previous === 0) {
        await tx.communityPublication.update({
          where: { id: row.id },
          data: { copyCount: { increment: 1 } },
        });
      }
      await writeAudit(tx, {
        actorId: userId,
        action: 'community.duplicate',
        targetType: 'publication',
        targetId: row.id,
        metadata: {
          kind: row.kind,
          copyId: result.id,
          target: 'teamId' in scope ? 'team' : 'personal',
        },
        requestId: request.id,
      });
      return result;
    });
  } catch (error) {
    await removeMediaFiles(
      store,
      [...copies.values()].map((copy) => copy.key),
      request.log,
    );
    throw error;
  }
}

async function createCopy(
  tx: Prisma.TransactionClient,
  snapshot: PublicationSnapshot,
  scope: Scope,
  userId: string,
  media: Map<string, MediaCopy>,
  title: string | undefined,
): Promise<CopyResult> {
  const strategyMax = 'teamId' in scope ? MAX_TEAM_STRATEGIES : MAX_PERSONAL_STRATEGIES;
  const lineupMax = 'teamId' in scope ? LINEUP_LIMITS.perTeam : LINEUP_LIMITS.perPersonal;
  switch (snapshot.kind) {
    case 'STRATEGY': {
      await countOrThrow(await tx.strategy.count({ where: scope }), 1, strategyMax, 'stratégies');
      const created = await tx.strategy.create({
        data: strategyData(snapshot.strategy, scope, userId, title),
        select: { id: true },
      });
      return { kind: 'STRATEGY', id: created.id, path: `/board/${created.id}` };
    }
    case 'LINEUP': {
      await countOrThrow(await tx.lineup.count({ where: scope }), 1, lineupMax, 'lineups');
      const created = await tx.lineup.create({
        data: lineupData(snapshot.lineup, scope, userId, media, title),
        select: { id: true },
      });
      return { kind: 'LINEUP', id: created.id, path: `/utility/${created.id}` };
    }
    case 'PLAYBOOK': {
      const { playbook } = snapshot;
      await countOrThrow(
        await tx.playbook.count({ where: scope }),
        1,
        PLAYBOOK_LIMITS.perSpace,
        'playbooks',
      );
      await countOrThrow(
        await tx.strategy.count({ where: scope }),
        playbook.strategies.length,
        strategyMax,
        'stratégies',
      );
      await countOrThrow(
        await tx.lineup.count({ where: scope }),
        playbook.lineups.length,
        lineupMax,
        'lineups',
      );
      const strategyIds: string[] = [];
      for (const item of playbook.strategies) {
        const created = await tx.strategy.create({
          data: strategyData(item.strategy, scope, userId),
          select: { id: true },
        });
        strategyIds.push(created.id);
      }
      const lineupIds: string[] = [];
      for (const item of playbook.lineups) {
        const created = await tx.lineup.create({
          data: lineupData(item.lineup, scope, userId, media),
          select: { id: true },
        });
        lineupIds.push(created.id);
      }
      const created = await tx.playbook.create({
        data: {
          ...scope,
          name: (title ?? playbook.name).slice(0, 60),
          description: playbook.description,
          createdById: userId,
          items: {
            create: playbook.strategies.map((item, position) => ({
              strategyId: strategyIds[position] ?? '',
              position,
              note: item.note,
            })),
          },
          lineups: {
            create: playbook.lineups.map((item, position) => ({
              lineupId: lineupIds[position] ?? '',
              position,
              note: item.note,
            })),
          },
        },
        select: { id: true },
      });
      return { kind: 'PLAYBOOK', id: created.id, path: `/playbook/${created.id}` };
    }
    case 'EXERCISE': {
      if (!('teamId' in scope)) throw new ApiError('VALIDATION_FAILED', 'Équipe attendue');
      await countOrThrow(
        await tx.trainingExercise.count({ where: { teamId: scope.teamId } }),
        1,
        TRAINING_LIMITS.exercisesPerTeam,
        'exercices',
      );
      const { exercise } = snapshot;
      const created = await tx.trainingExercise.create({
        data: {
          teamId: scope.teamId,
          title: title ?? exercise.title,
          description: exercise.description,
          category: exercise.category,
          durationMinutes: exercise.durationMinutes,
          mapSlug: exercise.mapSlug,
          createdById: userId,
        },
        select: { id: true },
      });
      return { kind: 'EXERCISE', id: created.id, path: '/training/exercises' };
    }
    case 'QUIZ': {
      const max = 'teamId' in scope ? QUIZ_LIMITS.perTeam : QUIZ_LIMITS.perPersonal;
      await countOrThrow(await tx.quiz.count({ where: scope }), 1, max, 'quiz');
      const { quiz } = snapshot;
      const created = await tx.quiz.create({
        data: {
          ...scope,
          authorId: userId,
          updatedById: userId,
          title: title ?? quiz.title,
          description: quiz.description,
          theme: quiz.theme,
          difficulty: quiz.difficulty,
          questions: {
            create: quiz.questions.map((question, position) => ({
              position,
              type: question.content.type,
              prompt: question.prompt,
              explanation: question.explanation ?? null,
              data: question.content,
            })),
          },
        },
        select: { id: true },
      });
      return { kind: 'QUIZ', id: created.id, path: `/academy/quizzes/${created.id}` };
    }
  }
}
