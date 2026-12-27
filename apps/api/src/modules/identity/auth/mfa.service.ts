import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { User } from '@prisma/client';
import { createHash, createHmac, randomInt, randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import type { MfaEnrolment, TwoStepStatus } from '@hajjly/shared';
import { AuditService } from '../../../platform/audit/audit.service';
import { APP_CONFIG, type AppConfig } from '../../../platform/config/config';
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

const RECOVERY_CODES = 8;
/** No 0/O or 1/I: they are copied by hand. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const normalizeRecovery = (code: string) => code.replace(/-/g, '').toUpperCase();
const hashRecoveryHmac = (pepper: string, userId: string, code: string) =>
  createHmac('sha256', pepper).update(`${userId}:${normalizeRecovery(code)}`).digest('hex');
/** Legacy unpeppered SHA-256 format kept only as a verification fallback for pre-existing codes. */
const hashRecoveryLegacy = (userId: string, code: string) =>
  createHash('sha256').update(`${userId}:${normalizeRecovery(code)}`).digest('hex');

const invalid = (message = 'That code is not right.') => new ApiError('MFA_INVALID', message, HttpStatus.BAD_REQUEST);

/**
 * Second factor: required for staff and operators (TRD 9.1), optional for travellers. The email code proves the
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
    @Inject(APP_CONFIG) private readonly config: AppConfig,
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
    if (!enrolling && code.length !== 6) {
      await this.useRecoveryCode(user, code);
      const unused = await this.redis.set(`mfa:token-used:${claims.jti}`, '1', 'EX', MFA_TOKEN_TTL_SECONDS, 'NX');
      if (unused !== 'OK') throw ApiError.unauthenticated('This sign-in has already been completed.');
      return user;
    }
    const encrypted = user.mfaSecret ?? (await this.redis.get(`mfa:pending:${user.id}`));
    if (!encrypted) throw invalid('Set up your authenticator app first.');

    await this.checkCode(user.id, encrypted, code);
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

  // ------------------------------------------------------------ Travellers: optional, managed while signed in

  async status(userId: string): Promise<TwoStepStatus> {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { mfaSecret: true, mfaRecovery: true } });
    return { enabled: !!u.mfaSecret, recoveryCodesLeft: u.mfaSecret ? u.mfaRecovery.length : 0 };
  }

  async start(userId: string): Promise<MfaEnrolment> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.mfaSecret) throw new ApiError('CONFLICT', 'Two-step sign-in is already on.', HttpStatus.CONFLICT);
    const secret = generateTotpSecret();
    await this.redis.set(`mfa:pending:${userId}`, this.cipher.encrypt(secret), 'EX', 15 * 60);
    return { secret, otpauthUrl: otpauthUrl(secret, user.email ?? userId) };
  }

  /** Turns it on once the app shows the right code. Returns the recovery codes, which are never shown again. */
  async turnOn(userId: string, code: string): Promise<string[]> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.mfaSecret) throw new ApiError('CONFLICT', 'Two-step sign-in is already on.', HttpStatus.CONFLICT);
    const pending = await this.redis.get(`mfa:pending:${userId}`);
    if (!pending) throw invalid('This setup has expired. Start again.');
    await this.limitGuesses(userId);
    await this.checkCode(userId, pending, code);
    const codes = await this.saveRecoveryCodes(userId, 'TWO_STEP_ON', { mfaSecret: pending });
    await this.redis.del(`mfa:pending:${userId}`);
    return codes;
  }

  async newRecoveryCodes(userId: string, code: string): Promise<string[]> {
    await this.assertStepUp(userId, code, true);
    return this.saveRecoveryCodes(userId, 'TWO_STEP_CODES_RENEWED');
  }

  async turnOff(userId: string, code: string): Promise<void> {
    await this.assertStepUp(userId, code, true);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { mfaSecret: null, mfaRecovery: [] } });
      await this.audit.record(tx, { action: 'TWO_STEP_OFF', entityType: 'User', entityId: userId });
    });
  }

  /** Asks for a fresh code before something that cannot be undone. Passes when two-step sign-in is off, unless it must be on. */
  async assertStepUp(userId: string, code: string | undefined, mustBeOn = false): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.mfaSecret) {
      if (mustBeOn) throw new ApiError('CONFLICT', 'Two-step sign-in is off.', HttpStatus.CONFLICT);
      return;
    }
    if (!code) throw new ApiError('MFA_REQUIRED', 'Enter the 6-digit code from your authenticator app.', HttpStatus.FORBIDDEN);
    await this.limitGuesses(userId);
    if (/^\d{6}$/.test(code)) await this.checkCode(userId, user.mfaSecret, code);
    else await this.useRecoveryCode(user, code);
  }

  private async limitGuesses(userId: string): Promise<void> {
    const key = `mfa:step-up:${userId}`;
    const attempts = await this.redis.incr(key);
    if (attempts === 1) await this.redis.expire(key, 15 * 60);
    if (attempts > MAX_ATTEMPTS * 2) throw new ApiError('RATE_LIMITED', 'Too many codes tried. Please wait 15 minutes.', HttpStatus.TOO_MANY_REQUESTS);
  }

  /** A code is valid for up to 90 seconds; the same one is never accepted twice. */
  private async checkCode(userId: string, encrypted: string, code: string): Promise<void> {
    const step = verifyTotp(this.cipher.decrypt(encrypted), code);
    if (step === null) throw invalid();
    const fresh = await this.redis.set(`mfa:used:${userId}:${step}`, '1', 'EX', 120, 'NX');
    if (fresh !== 'OK') throw invalid('That code was already used. Wait for the next one.');
  }

  private async useRecoveryCode(user: User, code: string): Promise<void> {
    const hmacHash = hashRecoveryHmac(this.config.OTP_PEPPER, user.id, code);
    const legacyHash = hashRecoveryLegacy(user.id, code);
    await this.prisma.$transaction(async (tx) => {
      // One statement, so two sign-ins cannot both use the same code.
      const usedHmac = await tx.$executeRaw`UPDATE "User" SET "mfaRecovery" = array_remove("mfaRecovery", ${hmacHash}), "updatedAt" = now() WHERE id = ${user.id}::uuid AND ${hmacHash} = ANY("mfaRecovery")`;
      if (!usedHmac) {
        const usedLegacy = await tx.$executeRaw`UPDATE "User" SET "mfaRecovery" = array_remove("mfaRecovery", ${legacyHash}), "updatedAt" = now() WHERE id = ${user.id}::uuid AND ${legacyHash} = ANY("mfaRecovery")`;
        if (!usedLegacy) throw invalid();
      }
      await this.audit.record(tx, { action: 'TWO_STEP_RECOVERY_USED', entityType: 'User', entityId: user.id, actorId: user.id, actorRole: user.role });
    });
  }

  private async saveRecoveryCodes(userId: string, action: string, extra: { mfaSecret?: string } = {}): Promise<string[]> {
    const part = () => Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
    const codes = Array.from({ length: RECOVERY_CODES }, () => `${part()}-${part()}`);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { ...extra, mfaRecovery: codes.map((c) => hashRecoveryHmac(this.config.OTP_PEPPER, userId, c)) } });
      await this.audit.record(tx, { action, entityType: 'User', entityId: userId });
    });
    return codes;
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
