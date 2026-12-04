import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { User } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import type { MfaEnrolment } from '@hajjly/shared';
import { AuditService } from '../../../platform/audit/audit.service';
import { FieldCipher } from '../../../platform/crypto/field-cipher';
import { ApiError } from '../../../platform/http/api-error';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { REDIS } from '../../../platform/redis/redis.module';
import { generateTotpSecret, otpauthUrl, verifyTotp } from './totp';

interface MfaTokenClaims {
  sub: string;
  jti: string;
  purpose: 'mfa';
}

const MFA_TOKEN_TTL_SECONDS = 5 * 60;
const MAX_ATTEMPTS = 5;

const invalid = (message = 'That code is not right.') => new ApiError('MFA_INVALID', message, HttpStatus.BAD_REQUEST);

/**
 * Second factor for staff and operators (TRD 9.1). The email code proves the
 * inbox; this proves the device. Secrets are stored encrypted (FieldCipher)
 * and each code can be used once.
 */
@Injectable()
export class MfaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly cipher: FieldCipher,
    private readonly audit: AuditService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  /** Issued after the email code: proves step one only. */
  issueChallengeToken(userId: string): string {
    return this.jwt.sign({ sub: userId, jti: randomUUID(), purpose: 'mfa' } satisfies MfaTokenClaims, { expiresIn: MFA_TOKEN_TTL_SECONDS, audience: 'mfa' });
  }

  /** First sign-in: create a secret, held in Redis until the first code confirms it. */
  async startEnrolment(mfaToken: string): Promise<MfaEnrolment> {
    const { user } = await this.readToken(mfaToken);
    if (user.mfaSecret) throw ApiError.forbidden('MFA is already set up for this account.');
    const secret = generateTotpSecret();
    await this.redis.set(`mfa:pending:${user.id}`, this.cipher.encrypt(secret), 'EX', MFA_TOKEN_TTL_SECONDS);
    return { secret, otpauthUrl: otpauthUrl(secret, user.email ?? user.id) };
  }

  /** Checks the authenticator code; on first sign-in also saves the secret. Returns the user. */
  async verify(mfaToken: string, code: string): Promise<User> {
    const { user, claims } = await this.readToken(mfaToken);

    const attempts = await this.redis.incr(`mfa:attempts:${claims.jti}`);
    if (attempts === 1) await this.redis.expire(`mfa:attempts:${claims.jti}`, MFA_TOKEN_TTL_SECONDS);
    if (attempts > MAX_ATTEMPTS) throw invalid('Too many wrong codes. Start signing in again.');

    const enrolling = !user.mfaSecret;
    const encrypted = user.mfaSecret ?? (await this.redis.get(`mfa:pending:${user.id}`));
    if (!encrypted) throw invalid('Set up your authenticator app first.');

    const step = verifyTotp(this.cipher.decrypt(encrypted), code);
    if (step === null) throw invalid();

    // A code is valid for up to 90 seconds; refuse to accept the same one twice.
    const fresh = await this.redis.set(`mfa:used:${user.id}:${step}`, '1', 'EX', 120, 'NX');
    if (fresh !== 'OK') throw invalid('That code was already used. Wait for the next one.');
    const tokenFresh = await this.redis.set(`mfa:token-used:${claims.jti}`, '1', 'EX', MFA_TOKEN_TTL_SECONDS, 'NX');
    if (tokenFresh !== 'OK') throw ApiError.unauthenticated('This sign-in has already been completed.');

    if (enrolling) {
      await this.prisma.$transaction(async (tx) => {
        await tx.user.update({ where: { id: user.id }, data: { mfaSecret: encrypted } });
        await this.audit.record(tx, { action: 'MFA_ENROLLED', entityType: 'User', entityId: user.id, actorId: user.id, actorRole: user.role });
      });
      await this.redis.del(`mfa:pending:${user.id}`);
    }
    return user;
  }

  private async readToken(token: string): Promise<{ user: User; claims: MfaTokenClaims }> {
    let claims: MfaTokenClaims;
    try {
      claims = this.jwt.verify<MfaTokenClaims>(token, { audience: 'mfa' });
    } catch {
      throw ApiError.unauthenticated('Your sign-in expired. Start again.');
    }
    if (claims.purpose !== 'mfa') throw ApiError.unauthenticated();
    const user = await this.prisma.user.findUnique({ where: { id: claims.sub } });
    if (!user || user.status !== 'ACTIVE') throw ApiError.unauthenticated();
    return { user, claims };
  }
}
