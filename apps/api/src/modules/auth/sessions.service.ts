import type { Database, PlatformRole } from '@pika-tactics/database';
import { generateToken, hmacSha256 } from '../../lib/crypto';

const DAY_MS = 24 * 60 * 60 * 1000;
/** lastSeenAt n'est réécrit qu'au-delà de ce délai (limite les écritures). */
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export interface SessionConfig {
  secret: string;
  ttlDays: number;
  idleDays: number;
}

export interface AuthenticatedUser {
  id: string;
  steamId64: string;
  platformRole: PlatformRole;
  displayName: string | null;
  personaName: string | null;
  avatarUrl: string | null;
  /** Création du compte (ancienneté exigée pour noter et commenter, ADR 0021). */
  createdAt: Date;
}

export interface AuthContext {
  sessionId: string;
  user: AuthenticatedUser;
}

export class SessionService {
  constructor(
    private readonly db: Database,
    private readonly config: SessionConfig,
  ) {}

  hash(token: string): string {
    return hmacSha256(this.config.secret, token);
  }

  get maxAgeSeconds(): number {
    return this.config.ttlDays * 24 * 60 * 60;
  }

  async create(
    userId: string,
    userAgent: string | undefined,
  ): Promise<{ token: string; sessionId: string }> {
    const token = generateToken();
    const session = await this.db.session.create({
      data: {
        tokenHash: this.hash(token),
        userId,
        userAgent: userAgent ? userAgent.slice(0, 255) : null,
        expiresAt: new Date(Date.now() + this.config.ttlDays * DAY_MS),
      },
      select: { id: true },
    });
    return { token, sessionId: session.id };
  }

  /**
   * Résout un jeton de session. Retourne null si la session est inconnue,
   * révoquée, expirée (absolue ou inactivité) ou si le compte est banni.
   */
  async resolve(token: string, now = new Date()): Promise<AuthContext | null> {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    const session = await this.db.session.findUnique({
      where: { tokenHash: this.hash(token) },
      include: {
        user: {
          select: {
            id: true,
            steamId64: true,
            platformRole: true,
            displayName: true,
            personaName: true,
            avatarUrl: true,
            createdAt: true,
            bannedAt: true,
          },
        },
      },
    });
    if (!session || session.revokedAt) return null;
    if (session.expiresAt <= now) return null;
    if (now.getTime() - session.lastSeenAt.getTime() > this.config.idleDays * DAY_MS) return null;
    if (session.user.bannedAt) return null;

    if (now.getTime() - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
      await this.db.session.update({ where: { id: session.id }, data: { lastSeenAt: now } });
    }
    const { bannedAt: _bannedAt, ...user } = session.user;
    return { sessionId: session.id, user };
  }

  async revoke(sessionId: string, userId: string): Promise<boolean> {
    const result = await this.db.session.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return result.count > 0;
  }

  async revokeAllForUser(userId: string, exceptSessionId?: string): Promise<number> {
    const result = await this.db.session.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
      },
      data: { revokedAt: new Date() },
    });
    return result.count;
  }

  async listActive(userId: string, now = new Date()) {
    return this.db.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: now } },
      select: { id: true, userAgent: true, createdAt: true, lastSeenAt: true, expiresAt: true },
      orderBy: { lastSeenAt: 'desc' },
      take: 50,
    });
  }

  /** Purge des sessions expirées ou révoquées depuis plus de 30 jours. */
  async purge(now = new Date()): Promise<number> {
    const threshold = new Date(now.getTime() - 30 * DAY_MS);
    const result = await this.db.session.deleteMany({
      where: { OR: [{ expiresAt: { lt: now } }, { revokedAt: { lt: threshold } }] },
    });
    return result.count;
  }
}
