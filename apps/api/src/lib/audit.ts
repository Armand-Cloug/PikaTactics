import type { Database, Prisma } from '@pika-tactics/database';

export type AuditAction =
  | 'auth.login'
  | 'auth.logout'
  | 'auth.session.revoke'
  | 'auth.session.revoke_others'
  | 'auth.login.denied_banned'
  | 'user.profile.update'
  | 'user.preferences.update'
  | 'user.analytics.sharing'
  | 'user.export'
  | 'user.delete'
  | 'team.create'
  | 'team.update'
  | 'team.delete'
  | 'team.member.leave'
  | 'team.member.update'
  | 'team.member.remove'
  | 'team.ownership.transfer'
  | 'team.invitation.create'
  | 'team.invitation.revoke'
  | 'team.invitation.accept'
  | 'team.roster.create'
  | 'team.roster.update'
  | 'team.roster.delete'
  | 'playbook.create'
  | 'playbook.update'
  | 'playbook.delete'
  | 'strategy.comment.delete'
  | 'admin.user.ban'
  | 'admin.user.unban'
  | 'admin.user.role'
  | 'admin.role.bootstrap'
  | 'admin.map.create'
  | 'admin.map.update'
  | 'admin.map.background'
  | 'admin.map.delete'
  | 'admin.map.version'
  | 'admin.map.extraction.request'
  | 'admin.map.extraction.cancel'
  | 'admin.map.extraction.finish'
  | 'admin.economy.import'
  | 'admin.economy.documented'
  | 'admin.economy.copy'
  | 'admin.economy.activate'
  | 'admin.economy.delete'
  | 'admin.leetify.validate'
  | 'admin.leetify.purge'
  | 'economy.scenario.create'
  | 'economy.scenario.delete'
  | 'strategy.create'
  | 'strategy.duplicate'
  | 'strategy.publish'
  | 'strategy.unpublish'
  | 'strategy.delete'
  | 'strategy.version.create'
  | 'strategy.version.restore'
  | 'strategy.version.delete'
  | 'lineup.create'
  | 'lineup.duplicate'
  | 'lineup.publish'
  | 'lineup.unpublish'
  | 'lineup.verify'
  | 'lineup.delete'
  | 'lineup.media.add'
  | 'lineup.media.delete'
  | 'training.session.create'
  | 'training.session.delete'
  | 'training.evaluation'
  | 'match.create'
  | 'match.delete'
  | 'match.result'
  | 'match.veto.record'
  | 'match.leetify.link'
  | 'community.publish'
  | 'community.visibility'
  | 'community.share_link'
  | 'community.refresh'
  | 'community.unpublish'
  | 'community.duplicate'
  | 'community.comment.delete'
  | 'community.report'
  | 'moderation.report.resolve'
  | 'moderation.publication.hide'
  | 'moderation.publication.restore'
  | 'moderation.publication.delete'
  | 'moderation.comment.hide'
  | 'moderation.comment.restore'
  | 'moderation.ratings.reset'
  | 'academy.quiz.create'
  | 'academy.quiz.publish'
  | 'academy.quiz.delete';

export interface AuditEntry {
  actorId: string | null;
  action: AuditAction;
  targetType?: string;
  targetId?: string;
  /** Métadonnées non sensibles uniquement. */
  metadata?: Prisma.InputJsonValue;
  requestId?: string;
}

type AuditWriter = Pick<Database, 'auditLog'>;

export async function writeAudit(db: AuditWriter, entry: AuditEntry): Promise<void> {
  await db.auditLog.create({
    data: {
      actorId: entry.actorId,
      action: entry.action,
      targetType: entry.targetType ?? null,
      targetId: entry.targetId ?? null,
      ...(entry.metadata === undefined ? {} : { metadata: entry.metadata }),
      requestId: entry.requestId ?? null,
    },
  });
}
