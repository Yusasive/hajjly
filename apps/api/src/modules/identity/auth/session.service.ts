import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Role } from '@prisma/client';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { MFA_ROLES, type ActiveSessionView } from '@hajjly/shared';
import { AuditService } from '../../../platform/audit/audit.service';
import { requestContext } from '../../../platform/context/request-context';
import { ApiError } from '../../../platform/http/api-error';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { REDIS } from '../../../platform/redis/redis.module';
import type { AccessTokenClaims } from './auth.types';

/** TRD 9.1 lifetimes. */
export const SESSION_POLICY = {
  accessTtlSeconds: 15 * 60,
  travellerRefreshTtlSeconds: 30 * 24 * 3600,
  staffRefreshTtlSeconds: 12 * 3600,
} as const;

export interface IssuedSession {
  accessToken: string;
  accessTtlSeconds: number;
  refreshToken: string;
  refreshExpiresAt: Date;
  familyId: string;
}

const ACCESS_AUDIENCE = 'access';

export type SignInMethod = 'EMAIL_CODE' | 'GOOGLE' | 'TWO_STEP';
type SessionUser = { id: string; role: Role; operatorId?: string | null };

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

/**
 * Access JWTs plus rotating refresh tokens grouped in families. Presenting a
 * refresh token that was already rotated or revoked is treated as theft: the
 * whole family is revoked and the user is signed out everywhere (TRD 9.1).
 */
@Injectable()
export class SessionService {
  private readonly logger = new Logger(SessionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async issue(user: SessionUser, method?: SignInMethod): Promise<IssuedSession> {
    const session = await this.mint(user, randomUUID());
    if (method) {
      await this.prisma.$transaction((tx) => this.audit.record(tx, { action: 'SIGNED_IN', entityType: 'Session', entityId: session.familyId, actorId: user.id, actorRole: user.role, after: { method } }));
    }
    return session;
  }

  /** Signs out one of the user's own devices. */
  async revokeOwn(userId: string, familyId: string): Promise<void> {
    if (!(await this.prisma.refreshToken.count({ where: { userId, familyId, revokedAt: null } }))) throw ApiError.notFound('That device is already signed out.');
    await this.revokeFamily(familyId, userId, 'SESSION_REVOKED_BY_USER');
  }

  async rotate(refreshToken: string | undefined): Promise<IssuedSession & { userId: string }> {
    if (!refreshToken) throw ApiError.unauthenticated();
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(refreshToken) },
      include: { user: { select: { id: true, role: true, status: true, operatorId: true } } },
    });
    if (!existing) throw ApiError.unauthenticated();

    if (existing.rotatedAt || existing.revokedAt) {
      await this.revokeFamily(existing.familyId, existing.userId, 'SESSION_REUSE_DETECTED');
      this.logger.warn({ userId: existing.userId, familyId: existing.familyId }, 'Refresh token reuse detected; family revoked');
      throw new ApiError('SESSION_REVOKED', 'Your session has ended. Please sign in again.', HttpStatus.UNAUTHORIZED);
    }
    if (existing.expiresAt <= new Date() || existing.user.status !== 'ACTIVE') {
      throw ApiError.unauthenticated();
    }

    // Conditional update so two concurrent refreshes cannot both succeed.
    const claimed = await this.prisma.refreshToken.updateMany({
      where: { id: existing.id, rotatedAt: null, revokedAt: null },
      data: { rotatedAt: new Date() },
    });
    if (claimed.count !== 1) {
      await this.revokeFamily(existing.familyId, existing.userId, 'SESSION_REUSE_DETECTED');
      throw new ApiError('SESSION_REVOKED', 'Your session has ended. Please sign in again.', HttpStatus.UNAUTHORIZED);
    }

    const session = await this.mint(existing.user, existing.familyId);
    return { ...session, userId: existing.userId };
  }

  /** Logout: revoke the family of the presented refresh token, if any. */
  async revokeByToken(refreshToken: string | undefined): Promise<void> {
    if (!refreshToken) return;
    const existing = await this.prisma.refreshToken.findUnique({ where: { tokenHash: sha256(refreshToken) } });
    if (existing) await this.revokeFamily(existing.familyId, existing.userId, 'SESSION_LOGOUT');
  }

  async revokeFamily(familyId: string, userId: string, action: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.refreshToken.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.record(tx, { action, entityType: 'Session', entityId: familyId, actorId: userId });
    });
    // Access tokens are stateless: deny this family's tokens until they would have expired anyway.
    await this.redis.set(`session:revoked:${familyId}`, '1', 'EX', SESSION_POLICY.accessTtlSeconds);
  }

  async revokeOtherFamilies(userId: string, keepFamilyId: string, action: string): Promise<void> {
    const families = await this.prisma.refreshToken.findMany({
      where: { userId, revokedAt: null, familyId: { not: keepFamilyId } },
      distinct: ['familyId'],
      select: { familyId: true },
    });
    for (const f of families) await this.revokeFamily(f.familyId, userId, action);
  }

  async listActiveForUser(userId: string, currentFamilyId: string): Promise<ActiveSessionView[]> {
    const rows = await this.prisma.refreshToken.findMany({
      where: { userId, revokedAt: null, rotatedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => ({
      familyId: r.familyId,
      current: r.familyId === currentFamilyId,
      ip: r.ip,
      userAgent: r.userAgent,
      lastActiveAt: r.createdAt.toISOString(),
      expiresAt: r.expiresAt.toISOString(),
    }));
  }

  async isFamilyRevoked(familyId: string): Promise<boolean> {
    return (await this.redis.exists(`session:revoked:${familyId}`)) === 1;
  }

  verifyAccessToken(token: string): AccessTokenClaims | null {
    try {
      // Audience check stops other tokens signed with the same key (e.g. MFA challenge tokens) passing as sessions.
      return this.jwt.verify<AccessTokenClaims>(token, { audience: ACCESS_AUDIENCE });
    } catch {
      return null;
    }
  }

  private async mint(user: SessionUser, familyId: string): Promise<IssuedSession> {
    const refreshToken = randomBytes(32).toString('base64url');
    const ttl = MFA_ROLES.includes(user.role) ? SESSION_POLICY.staffRefreshTtlSeconds : SESSION_POLICY.travellerRefreshTtlSeconds;
    const refreshExpiresAt = new Date(Date.now() + ttl * 1000);
    const ctx = requestContext.get();

    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        familyId,
        tokenHash: sha256(refreshToken),
        expiresAt: refreshExpiresAt,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
    });

    const claims: AccessTokenClaims = { sub: user.id, role: user.role, sid: familyId, ...(user.operatorId ? { oid: user.operatorId } : {}) };
    const accessToken = this.jwt.sign(claims, { expiresIn: SESSION_POLICY.accessTtlSeconds, audience: ACCESS_AUDIENCE });
    return { accessToken, accessTtlSeconds: SESSION_POLICY.accessTtlSeconds, refreshToken, refreshExpiresAt, familyId };
  }
}
