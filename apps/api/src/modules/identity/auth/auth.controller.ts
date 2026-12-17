import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  MFA_ROLES,
  forgotPasswordSchema,
  googleAuthSchema,
  loginSchema,
  mfaTokenSchema,
  mfaVerifySchema,
  registerSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  verifyEmailSchema,
  type CodeRequestResult,
  type MfaEnrolment,
  type RegisterResult,
  type SessionResult,
  type SignInResult,
} from '@hajjly/shared';
import type { User } from '@prisma/client';
import type { Request, Response } from 'express';
import Redis from 'ioredis';
import { z } from 'zod';
import { GOOGLE_AUTH_PROVIDER, type GoogleAuthProvider } from '../../../integrations/google/google-auth.provider';
import { APP_CONFIG, AppConfig } from '../../../platform/config/config';
import { ApiError } from '../../../platform/http/api-error';
import { ZodPipe } from '../../../platform/http/zod.pipe';
import { REDIS } from '../../../platform/redis/redis.module';
import { UsersService } from '../users/users.service';
import { clearSessionCookies, COOKIE, setCsrfCookie, setSessionCookies } from './cookies';
import { Public } from './decorators';
import { CODE_POLICY, EmailCodeService } from './email-code.service';
import { MfaService } from './mfa.service';
import { dummyPasswordVerify, hashPassword, verifyPassword } from './password';
import { SessionService } from './session.service';

const refreshBodySchema = z.object({ refreshToken: z.string().min(20).optional() }).default({});

const LOGIN_MAX_FAILURES = 5;
const LOGIN_LOCK_SECONDS = 15 * 60;

@Public()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly codes: EmailCodeService,
    private readonly sessions: SessionService,
    private readonly users: UsersService,
    private readonly mfa: MfaService,
    @Inject(GOOGLE_AUTH_PROVIDER) private readonly google: GoogleAuthProvider,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Issues the double-submit CSRF cookie. The web app calls this before its first POST. */
  @Get('csrf')
  csrf(@Res({ passthrough: true }) res: Response): { csrfToken: string } {
    return { csrfToken: setCsrfCookie(res, this.config) };
  }

  /** Traveller signup with email and password. Sends a 6-digit email verification code. */
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  async register(@Body(new ZodPipe(registerSchema)) body: ReturnType<typeof registerSchema.parse>, @Req() req: Request): Promise<RegisterResult> {
    const passwordHash = await hashPassword(body.password);
    await this.users.registerWithPassword({ email: body.email, passwordHash, firstName: body.firstName, lastName: body.lastName });
    const sent = await this.codes.send('VERIFY_EMAIL', body.email, req.ip);
    return { email: body.email, verificationRequired: true, ...sent };
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  async verifyEmail(@Body(new ZodPipe(verifyEmailSchema)) body: ReturnType<typeof verifyEmailSchema.parse>, @Res({ passthrough: true }) res: Response): Promise<SessionResult> {
    await this.codes.verify('VERIFY_EMAIL', body.email, body.code);
    const user = await this.users.markEmailVerified(body.email);
    if (user.status !== 'ACTIVE') throw ApiError.forbidden('This account is suspended. Contact support.');
    return this.startSession(user, res);
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('verify-email/resend')
  @HttpCode(HttpStatus.ACCEPTED)
  async resendVerification(@Body(new ZodPipe(resendVerificationSchema)) body: ReturnType<typeof resendVerificationSchema.parse>, @Req() req: Request): Promise<CodeRequestResult> {
    const user = await this.users.findByEmail(body.email);
    if (user && !user.emailVerified && user.status === 'ACTIVE') {
      return this.codes.send('VERIFY_EMAIL', body.email, req.ip);
    }
    return { resendAfterSeconds: CODE_POLICY.resendSeconds, expiresInSeconds: CODE_POLICY.ttlSeconds };
  }

  /** Sign in with email and password (Travellers get a session; Staff/Operators get an MFA challenge). */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body(new ZodPipe(loginSchema)) body: ReturnType<typeof loginSchema.parse>, @Res({ passthrough: true }) res: Response): Promise<SignInResult> {
    const lockKey = `login:lock:${body.email}`;
    const failKey = `login:fail:${body.email}`;
    const lockTtl = await this.redis.ttl(lockKey);
    if (lockTtl > 0) {
      const mins = Math.max(1, Math.ceil(lockTtl / 60));
      throw new ApiError('ACCOUNT_LOCKED', `Too many failed sign-in attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`, HttpStatus.TOO_MANY_REQUESTS, {
        retryAfterSeconds: lockTtl,
      });
    }

    const user = await this.users.findByEmail(body.email);
    if (!user || !user.passwordHash) {
      await dummyPasswordVerify(body.password);
      await this.recordLoginFailure(failKey, lockKey);
      throw new ApiError('INVALID_CREDENTIALS', 'Invalid email or password.', HttpStatus.UNAUTHORIZED);
    }
    const ok = await verifyPassword(body.password, user.passwordHash);
    if (!ok) {
      await this.recordLoginFailure(failKey, lockKey);
      throw new ApiError('INVALID_CREDENTIALS', 'Invalid email or password.', HttpStatus.UNAUTHORIZED);
    }

    await this.redis.del(failKey);

    if (user.status !== 'ACTIVE') {
      throw ApiError.forbidden('This account is suspended. Contact support.');
    }
    if (MFA_ROLES.includes(user.role)) {
      return { kind: 'MFA_REQUIRED', mfaToken: this.mfa.issueChallengeToken(user.id), enrolmentRequired: !user.mfaSecret };
    }
    if (!user.emailVerified) {
      throw new ApiError('EMAIL_NOT_VERIFIED', 'Please verify your email address before signing in.', HttpStatus.FORBIDDEN, { email: user.email });
    }
    return this.startSession(user, res);
  }

  private async recordLoginFailure(failKey: string, lockKey: string): Promise<void> {
    const count = await this.redis.incr(failKey);
    if (count === 1) await this.redis.expire(failKey, LOGIN_LOCK_SECONDS);
    if (count >= LOGIN_MAX_FAILURES) {
      await this.redis.set(lockKey, '1', 'EX', LOGIN_LOCK_SECONDS);
      await this.redis.del(failKey);
    }
  }

  /** Traveller sign-in or sign-up with a Google ID token. Refused for staff and operator roles. */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('google')
  @HttpCode(HttpStatus.OK)
  async googleSignIn(@Body(new ZodPipe(googleAuthSchema)) body: ReturnType<typeof googleAuthSchema.parse>, @Res({ passthrough: true }) res: Response): Promise<SessionResult> {
    const identity = await this.google.verifyIdToken(body.idToken);
    const user = await this.users.findOrCreateGoogleTraveller(identity);
    if (user.status !== 'ACTIVE') throw ApiError.forbidden('This account is suspended. Contact support.');
    return this.startSession(user, res);
  }

  /** Sends a 6-digit password reset code if the account exists. Always returns 202 to prevent email enumeration. */
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('password/forgot')
  @HttpCode(HttpStatus.ACCEPTED)
  async forgotPassword(@Body(new ZodPipe(forgotPasswordSchema)) body: ReturnType<typeof forgotPasswordSchema.parse>, @Req() req: Request): Promise<CodeRequestResult> {
    const user = await this.users.findByEmail(body.email);
    if (user && user.status === 'ACTIVE') {
      return this.codes.send('RESET_PASSWORD', body.email, req.ip);
    }
    return { resendAfterSeconds: CODE_POLICY.resendSeconds, expiresInSeconds: CODE_POLICY.ttlSeconds };
  }

  /** Verifies the reset code, updates the password, and revokes all active sessions for the user. */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('password/reset')
  @HttpCode(HttpStatus.NO_CONTENT)
  async resetPassword(@Body(new ZodPipe(resetPasswordSchema)) body: ReturnType<typeof resetPasswordSchema.parse>): Promise<void> {
    await this.codes.verify('RESET_PASSWORD', body.email, body.code);
    const user = await this.users.findByEmail(body.email);
    if (!user || user.status !== 'ACTIVE') throw ApiError.forbidden('This account cannot reset its password.');
    const passwordHash = await hashPassword(body.newPassword);
    await this.users.updatePassword(user.id, passwordHash);
    await this.sessions.revokeAllForUser(user.id, 'SESSION_REVOKED_PASSWORD_RESET');
  }

  /** First staff/operator sign-in: returns the authenticator secret and QR URI. */
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('mfa/enrol')
  @HttpCode(HttpStatus.OK)
  enrol(@Body(new ZodPipe(mfaTokenSchema)) body: ReturnType<typeof mfaTokenSchema.parse>): Promise<MfaEnrolment> {
    return this.mfa.startEnrolment(body.mfaToken);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('mfa/verify')
  @HttpCode(HttpStatus.OK)
  async verifyMfa(@Body(new ZodPipe(mfaVerifySchema)) body: ReturnType<typeof mfaVerifySchema.parse>, @Res({ passthrough: true }) res: Response): Promise<SessionResult> {
    const user = await this.mfa.verify(body.mfaToken, body.code);
    return this.startSession(user, res);
  }

  private async startSession(user: User, res: Response): Promise<SessionResult> {
    const session = await this.sessions.issue(user);
    setSessionCookies(res, this.config, session);
    const me = await this.users.getMe(user.id);
    return { kind: 'SESSION', user: me, needsOnboarding: this.users.needsOnboarding(me) };
  }

  /** Rotates the refresh token. Web sends the cookie; native apps send it in the body. */
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(@Req() req: Request, @Body(new ZodPipe(refreshBodySchema)) body: { refreshToken?: string }, @Res({ passthrough: true }) res: Response): Promise<SessionResult> {
    try {
      const session = await this.sessions.rotate(req.cookies?.[COOKIE.REFRESH] ?? body.refreshToken);
      setSessionCookies(res, this.config, session);
      const me = await this.users.getMe(session.userId);
      return { kind: 'SESSION', user: me, needsOnboarding: this.users.needsOnboarding(me) };
    } catch (err) {
      clearSessionCookies(res, this.config);
      throw err;
    }
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.sessions.revokeByToken(req.cookies?.[COOKIE.REFRESH]);
    clearSessionCookies(res, this.config);
  }
}
