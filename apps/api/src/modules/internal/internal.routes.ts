import { boardDocumentSchema } from '@pika-tactics/tactical-engine';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { syncStrategyLineups } from '../lineups/lineups.service';
import { safeEqual } from '../../lib/crypto';
import { ApiError, conflict, notFound } from '../../lib/errors';
import { readDocument, resolveStrategyAccess } from '../strategies/strategies.service';
import { displayNameOf } from '../users/users.schemas';

/**
 * Routes internes appelées par le service collaboratif (ADR 0016). Elles ne
 * sont pas sous /api (donc non routées par Traefik) et exigent
 * INTERNAL_API_TOKEN.
 *
 * L'API reste l'unique autorité sur les permissions et la seule à écrire en
 * base : le service collaboratif demande une décision pour chaque connexion
 * (puis périodiquement), charge et enregistre les documents par ces routes.
 */

/** Taille maximale d'un état Yjs persisté (le service compacte bien avant). */
export const COLLAB_STATE_MAX_BYTES = 4 * 1024 * 1024;

/** `strategy:<identifiant>:<époque>` */
const DOCUMENT_NAME = /^strategy:([a-z0-9]{20,32}):(0|[1-9]\d{0,8})$/;

export function parseDocumentName(name: string): { strategyId: string; epoch: number } | null {
  const match = DOCUMENT_NAME.exec(name);
  if (!match?.[1] || !match[2]) return null;
  return { strategyId: match[1], epoch: Number(match[2]) };
}

const nameParams = z.object({ name: z.string().max(80) });

function documentOf(name: string) {
  const parsed = parseDocumentName(name);
  if (!parsed) throw new ApiError('VALIDATION_FAILED', 'Nom de document invalide');
  return parsed;
}

export async function internalRoutes(fastify: FastifyInstance): Promise<void> {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.addHook('onRequest', async (request) => {
    const header = request.headers.authorization ?? '';
    const provided = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
    if (!provided || !safeEqual(provided, app.env.INTERNAL_API_TOKEN)) {
      throw new ApiError('NOT_FOUND', 'Ressource introuvable');
    }
  });

  app.post(
    '/collab/authorize',
    {
      schema: {
        hide: true,
        body: z
          .object({ sessionToken: z.string().max(128), documentName: z.string().max(80) })
          .strict(),
        response: {
          200: z.object({
            allowed: z.boolean(),
            readOnly: z.boolean(),
            reason: z.string().optional(),
            user: z.object({ id: z.string(), name: z.string() }).optional(),
          }),
        },
      },
    },
    async (request) => {
      const auth = await app.sessions.resolve(request.body.sessionToken);
      if (!auth) return { allowed: false, readOnly: true, reason: 'UNAUTHENTICATED' };
      const user = { id: auth.user.id, name: displayNameOf(auth.user) };
      const parsed = parseDocumentName(request.body.documentName);
      if (!parsed) return { allowed: false, readOnly: true, reason: 'INVALID_DOCUMENT', user };
      // L'identifiant ne vaut jamais autorisation : mêmes contrôles que l'API
      // REST (membre, rôle, brouillon). Introuvable = refus, sans détail.
      let access;
      try {
        access = await resolveStrategyAccess(app, auth, parsed.strategyId);
      } catch (error) {
        if (error instanceof ApiError && error.statusCode === 404) {
          return { allowed: false, readOnly: true, reason: 'NOT_FOUND', user };
        }
        throw error;
      }
      if (access.strategy.collabEpoch !== parsed.epoch) {
        return { allowed: false, readOnly: true, reason: 'STALE', user };
      }
      return { allowed: true, readOnly: !access.permissions.edit, user };
    },
  );

  app.get(
    '/collab/documents/:name',
    {
      schema: {
        hide: true,
        params: nameParams,
        response: {
          200: z.object({
            epoch: z.number().int(),
            /** État Yjs (base64) de l'époque courante ; null = à construire depuis `document`. */
            state: z.string().nullable(),
            document: z.unknown(),
          }),
        },
      },
    },
    async (request) => {
      const { strategyId, epoch } = documentOf(request.params.name);
      const strategy = await app.db.strategy.findUnique({
        where: { id: strategyId },
        select: { document: true, collabEpoch: true, collab: true },
      });
      if (!strategy) throw notFound('Stratégie introuvable');
      if (strategy.collabEpoch !== epoch) throw conflict('Époque collaborative périmée');
      const document = readDocument(strategy.document);
      if (!document) throw new ApiError('INTERNAL_ERROR', 'Document de stratégie illisible');
      const state =
        strategy.collab && strategy.collab.epoch === epoch
          ? Buffer.from(strategy.collab.state).toString('base64')
          : null;
      return { epoch, state, document };
    },
  );

  app.put(
    '/collab/documents/:name',
    {
      // État Yjs en base64 (4/3) + document JSON (≤ 640 Kio).
      bodyLimit: Math.ceil((COLLAB_STATE_MAX_BYTES * 4) / 3) + 1024 * 1024,
      schema: {
        hide: true,
        params: nameParams,
        body: z
          .object({
            state: z.string().max(Math.ceil((COLLAB_STATE_MAX_BYTES * 4) / 3) + 4),
            document: z.unknown(),
            /** Dernier éditeur (attribution de la modification). */
            editorId: z.string().max(32).nullable(),
            /**
             * `initial` : premier état construit depuis le JSON (document inchangé,
             * ni révision ni auteur modifiés) ; `update` : modification ;
             * `compact` : état reconstruit, l'époque est incrémentée.
             */
            kind: z.enum(['initial', 'update', 'compact']),
          })
          .strict(),
        response: {
          200: z.object({ revision: z.number().int(), epoch: z.number().int() }),
        },
      },
    },
    async (request) => {
      const { strategyId, epoch } = documentOf(request.params.name);
      const parsed = boardDocumentSchema.safeParse(request.body.document);
      if (!parsed.success) {
        throw new ApiError('VALIDATION_FAILED', 'Document collaboratif invalide');
      }
      if (!/^[A-Za-z0-9+/]*={0,2}$/.test(request.body.state)) {
        throw new ApiError('VALIDATION_FAILED', 'État collaboratif invalide');
      }
      const state = Buffer.from(request.body.state, 'base64');
      if (state.byteLength === 0 || state.byteLength > COLLAB_STATE_MAX_BYTES) {
        throw new ApiError('VALIDATION_FAILED', 'État collaboratif hors limites');
      }
      const { editorId, kind } = request.body;
      const compact = kind === 'compact';
      return app.db.$transaction(async (tx) => {
        if (kind === 'initial') {
          const current = await tx.strategy.findUnique({
            where: { id: strategyId },
            select: { collabEpoch: true, revision: true },
          });
          if (!current || current.collabEpoch !== epoch) {
            throw conflict('Époque collaborative périmée');
          }
          await tx.strategyCollabState.upsert({
            where: { strategyId },
            create: { strategyId, epoch, state },
            update: { epoch, state },
          });
          return { revision: current.revision, epoch };
        }
        const editor = editorId
          ? await tx.user.findUnique({ where: { id: editorId }, select: { id: true } })
          : null;
        // Garde d'époque : une session périmée (document remplacé entre-temps)
        // n'écrase jamais l'état courant.
        const result = await tx.strategy.updateMany({
          where: { id: strategyId, collabEpoch: epoch },
          data: {
            document: parsed.data,
            revision: { increment: 1 },
            ...(editor ? { updatedById: editor.id } : {}),
            ...(compact ? { collabEpoch: { increment: 1 } } : {}),
          },
        });
        if (result.count === 0) throw conflict('Époque collaborative périmée');
        const nextEpoch = compact ? epoch + 1 : epoch;
        await tx.strategyCollabState.upsert({
          where: { strategyId },
          create: { strategyId, epoch: nextEpoch, state },
          update: { epoch: nextEpoch, state },
        });
        const { revision, teamId, ownerId } = await tx.strategy.findUniqueOrThrow({
          where: { id: strategyId },
          select: { revision: true, teamId: true, ownerId: true },
        });
        // Lineups liées par les grenades du document (Utility Lab, v0.5).
        await syncStrategyLineups(tx, { id: strategyId, teamId, ownerId }, parsed.data);
        return { revision, epoch: nextEpoch };
      });
    },
  );
}
