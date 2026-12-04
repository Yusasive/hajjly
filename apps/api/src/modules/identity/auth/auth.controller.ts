import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  MFA_ROLES,
  mfaTokenSchema,
  mfaVerifySchema,
  otpRequestSchema,
  otpVerifySchema,
  type MfaEnrolment,
  type OtpRequestResult,
  type SessionResult,
  type SignInResult,
} from '@hajjly/shared';
import type { User } from '@prisma/client';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { APP_CONFIG, AppConfig } from '../../../platform/config/config';
import { ApiError } from '../../../platform/http/api-error';
import { ZodPipe } from '../../../platform/http/zod.pipe';
import { UsersService } from '../users/users.service';
import { clearSessionCookies, COOKIE, setCsrfCookie, setSessionCookies } from './cookies';
import { Public } from './decorators';
import { MfaService } from './mfa.service';
import { OtpService } from './otp.service';
import { SessionService } from './session.service';

const refreshBodySchema = z.object({ refreshToken: z.string().min(20).optional() }).default({});

@Public()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly otp: OtpService,
    private readonly sessions: SessionService,
    private readonly users: UsersService,
    private readonly mfa: MfaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Issues the double-submit CSRF cookie. The web app calls this before its first POST. */
  @Get('csrf')
  csrf(@Res({ passthrough: true }) res: Response): { csrfToken: string } {
    return { csrfToken: setCsrfCookie(res, this.config) };
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('otp/request')
  @HttpCode(HttpStatus.ACCEPTED)
  request(@Body(new ZodPipe(otpRequestSchema)) body: ReturnType<typeof otpRequestSchema.parse>, @Req() req: Request): Promise<OtpRequestResult> {
    return this.otp.request(body.channel, body.identifier, req.ip);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('otp/verify')
  @HttpCode(HttpStatus.OK)
  async verify(@Body(new ZodPipe(otpVerifySchema)) body: ReturnType<typeof otpVerifySchema.parse>, @Res({ passthrough: true }) res: Response): Promise<SignInResult> {
    await this.otp.verify(body.channel, body.identifier, body.code);
    const user = await this.users.findOrCreateVerified(body.channel, body.identifier);

    if (user.status !== 'ACTIVE') throw ApiError.forbidden('This account is suspended. Contact support.');
    if (MFA_ROLES.includes(user.role)) {
      // TRD 9.1: staff and operators sign in with email, then TOTP. No session yet.
      if (body.channel !== 'EMAIL') {
        throw new ApiError('MFA_REQUIRED', 'Staff and operator accounts sign in with their work email.', HttpStatus.FORBIDDEN);
      }
      return { kind: 'MFA_REQUIRED', mfaToken: this.mfa.issueChallengeToken(user.id), enrolmentRequired: !user.mfaSecret };
    }

    return this.startSession(user, res);
  }

  /** First staff sign-in: returns the authenticator secret and QR URI. */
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
