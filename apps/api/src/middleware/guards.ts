import {
  platformRoleHas,
  teamRoleHas,
  type PlatformPermission,
  type TeamPermission,
} from '@pika-tactics/types';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ApiError, forbidden, notFound, unauthenticated } from '../lib/errors';
import type { AuthContext } from '../modules/auth/sessions.service';

/** Exige une session valide ; retourne le contexte typé. */
export function requireAuth(request: FastifyRequest): AuthContext {
  if (!request.auth) throw unauthenticated();
  return request.auth;
}

/** Contrôle d'une permission de plateforme (administration, modération). */
export function requirePlatformPermission(
  request: FastifyRequest,
  permission: PlatformPermission,
): AuthContext {
  const auth = requireAuth(request);
  if (!platformRoleHas(auth.user.platformRole, permission)) throw forbidden();
  return auth;
}

/**
 * Charge l'appartenance de l'utilisateur à une équipe et vérifie la
 * permission. Un non-membre reçoit 404 (et non 403) : l'existence d'une
 * équipe privée n'est pas divulguée.
 */
export async function requireTeamPermission(
  app: FastifyInstance,
  request: FastifyRequest,
  teamSlug: string,
  permission: TeamPermission,
) {
  const auth = requireAuth(request);
  const membership = await app.db.teamMember.findFirst({
    where: { userId: auth.user.id, team: { slug: teamSlug } },
    include: { team: true },
  });
  if (!membership) throw notFound('Équipe introuvable');
  if (!teamRoleHas(membership.role, permission)) throw forbidden();
  return { auth, membership, team: membership.team };
}

export function assertNotSelf(actorId: string, targetId: string): void {
  if (actorId === targetId)
    throw new ApiError('FORBIDDEN', 'Action impossible sur votre propre compte');
}
