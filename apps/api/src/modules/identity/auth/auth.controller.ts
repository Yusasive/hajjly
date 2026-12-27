import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  MFA_ROLES,
  googleAuthSchema,
  mfaTokenSchema,
  mfaVerifySchema,
  requestCodeSchema,
  verifyCodeSchema,
  type CodeRequestResult,
  type MfaEnrolment,
  type SessionResult,
  type SignInResult,
} from '@hajjly/shared';
import type { User } from '@prisma/client';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { GOOGLE_AUTH_PROVIDER, type GoogleAuthProvider } from '../../../integrations/google/google-auth.provider';
import { APP_CONFIG, AppConfig } from '../../../platform/config/config';
import { ApiError } from '../../../platform/http/api-error';
import { ZodPipe } from '../../../platform/http/zod.pipe';
import { UsersService } from '../users/users.service';
import { clearSessionCookies, COOKIE, setCsrfCookie, setSessionCookies } from './cookies';
import { Public } from './decorators';
import { EmailCodeService } from './email-code.service';
import { MfaService } from './mfa.service';
import { SessionService, type SignInMethod } from './session.service';

const refreshBodySchema = z.object({ refreshToken: z.string().min(20).optional() }).default({});

@Public()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly codes: EmailCodeService,
    private readonly sessions: SessionService,
    private readonly users: UsersService,
    private readonly mfa: MfaService,
    @Inject(GOOGLE_AUTH_PROVIDER) private readonly google: GoogleAuthProvider,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Issues the double-submit CSRF cookie. The web app calls this before its first POST. */
  @Get('csrf')
  csrf(@Res({ passthrough: true }) res: Response): { csrfToken: string } {
    return { csrfToken: setCsrfCookie(res, this.config) };
  }

  /**
   * Step one for everyone: emails a 6-digit code. Always sends, so the response
   * never reveals whether an account exists.
   */
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('code/request')
  @HttpCode(HttpStatus.ACCEPTED)
  requestCode(@Body(new ZodPipe(requestCodeSchema)) body: ReturnType<typeof requestCodeSchema.parse>, @Req() req: Request): Promise<CodeRequestResult> {
    return this.codes.send(body.email, req.ip);
  }

  /**
   * Step two. Travellers get a session, and a new email gets a traveller account.
   * Staff, operators and travellers with two-step sign-in get an MFA challenge: the code alone never signs them in.
   */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('code/verify')
  @HttpCode(HttpStatus.OK)
  async verifyCode(@Body(new ZodPipe(verifyCodeSchema)) body: ReturnType<typeof verifyCodeSchema.parse>, @Res({ passthrough: true }) res: Response): Promise<SignInResult> {
    await this.codes.verify(body.email, body.code);
    const user = await this.users.findOrCreateByVerifiedEmail(body.email);
    if (user.status !== 'ACTIVE') throw ApiError.forbidden('This account is suspended. Contact support.');
    if (MFA_ROLES.includes(user.role) || user.mfaSecret) {
      return { kind: 'MFA_REQUIRED', mfaToken: this.mfa.issueChallengeToken(user.id), enrolmentRequired: !user.mfaSecret };
    }
    return this.startSession(user, res, 'EMAIL_CODE');
  }

  /** Traveller sign-in or sign-up with a Google ID token. Refused for staff and operator roles. */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('google')
  @HttpCode(HttpStatus.OK)
  async googleSignIn(@Body(new ZodPipe(googleAuthSchema)) body: ReturnType<typeof googleAuthSchema.parse>, @Res({ passthrough: true }) res: Response): Promise<SignInResult> {
    const identity = await this.google.verifyIdToken(body.idToken);
    const user = await this.users.findOrCreateGoogleTraveller(identity);
    if (user.status !== 'ACTIVE') throw ApiError.forbidden('This account is suspended. Contact support.');
    if (user.mfaSecret) return { kind: 'MFA_REQUIRED', mfaToken: this.mfa.issueChallengeToken(user.id), enrolmentRequired: false };
    return this.startSession(user, res, 'GOOGLE');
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
    return this.startSession(user, res, 'TWO_STEP');
  }

  private async startSession(user: User, res: Response, method: SignInMethod): Promise<SessionResult> {
    const session = await this.sessions.issue(user, method);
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
  async logout(@Req() req: Request, @Body(new ZodPipe(refreshBodySchema)) body: { refreshToken?: string }, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.sessions.revokeByToken(req.cookies?.[COOKIE.REFRESH] ?? body?.refreshToken);
    clearSessionCookies(res, this.config);
  }
}
