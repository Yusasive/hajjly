import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import Redis from 'ioredis';
import type { CodeRequestResult } from '@hajjly/shared';
import { EMAIL_PROVIDER, EmailProvider } from '../../../integrations/email/email.provider';
import { renderHajjlyEmail } from '../../../integrations/email/email-template';
import { APP_CONFIG, AppConfig } from '../../../platform/config/config';
import { ApiError } from '../../../platform/http/api-error';
import { REDIS } from '../../../platform/redis/redis.module';

export type EmailCodePurpose = 'VERIFY_EMAIL' | 'RESET_PASSWORD';

/** 6 digits, 10-minute expiry, 5 attempts, resend after 60 seconds. */
export const CODE_POLICY = {
  ttlSeconds: 600,
  maxAttempts: 5,
  resendSeconds: 60,
  maxSendsPerEmailPerHour: 10,
  maxSendsPerIpPerHour: 30,
} as const;

@Injectable()
export class EmailCodeService {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(EMAIL_PROVIDER) private readonly email: EmailProvider,
  ) {}

  async send(purpose: EmailCodePurpose, emailAddress: string, ip: string | undefined): Promise<CodeRequestResult> {
    const id = `${purpose}:${emailAddress}`;

    const cooldownTtl = await this.redis.ttl(`ecode:cooldown:${id}`);
    if (cooldownTtl > 0) {
      throw new ApiError('OTP_RESEND_TOO_SOON', `Please wait ${cooldownTtl} seconds before requesting another code.`, HttpStatus.TOO_MANY_REQUESTS, {
        retryAfterSeconds: cooldownTtl,
      });
    }
    await this.enforceHourlyCap(`ecode:sends:id:${id}`, CODE_POLICY.maxSendsPerEmailPerHour);
    if (ip) await this.enforceHourlyCap(`ecode:sends:ip:${ip}`, CODE_POLICY.maxSendsPerIpPerHour);

    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    await this.redis
      .multi()
      .set(`ecode:code:${id}`, this.hash(id, code), 'EX', CODE_POLICY.ttlSeconds)
      .del(`ecode:attempts:${id}`)
      .set(`ecode:cooldown:${id}`, '1', 'EX', CODE_POLICY.resendSeconds)
      .exec();

    if (purpose === 'VERIFY_EMAIL') {
      await this.email.send({
        to: emailAddress,
        subject: `Verify your Hajjly email: ${code}`,
        text: `Your Hajjly verification code is ${code}. It expires in 10 minutes. Do not share it with anyone.`,
        html: renderHajjlyEmail({
          eyebrow: 'Email Verification',
          title: 'Verify your email address',
          paragraphs: [
            'Assalamu alaikum,',
            'Enter the 6-digit verification code below to finish creating your Hajjly account and start exploring curated Hajj and Umrah cohorts.',
          ],
          code: { value: code, expiresLabel: 'Valid for 10 minutes · One-time use' },
          footnote: 'If you did not create a Hajjly account, you can safely ignore this email.',
        }),
      });
    } else {
      await this.email.send({
        to: emailAddress,
        subject: `Reset your Hajjly password: ${code}`,
        text: `Your Hajjly password reset code is ${code}. It expires in 10 minutes. If you did not request this, you can ignore this email.`,
        html: renderHajjlyEmail({
          eyebrow: 'Password Reset',
          title: 'Reset your password',
          paragraphs: [
            'Assalamu alaikum,',
            'We received a request to reset the password for your Hajjly account. Enter the 6-digit code below on the sign-in page to choose a new password.',
          ],
          code: { value: code, expiresLabel: 'Valid for 10 minutes · One-time use' },
          footnote: 'If you did not request a password reset, you can safely ignore this email — your password will remain unchanged.',
        }),
      });
    }

    return { resendAfterSeconds: CODE_POLICY.resendSeconds, expiresInSeconds: CODE_POLICY.ttlSeconds };
  }

  /**
   * Sends a 24-hour set-password code to a newly invited staff or operator user.
   * Uses the RESET_PASSWORD code key so the recipient can complete onboarding
   * directly via POST /auth/password/reset.
   */
  async sendInviteSetPassword(emailAddress: string, firstName: string | null, role: string): Promise<void> {
    const id = `RESET_PASSWORD:${emailAddress}`;
    const ttlSeconds = 24 * 3600;
    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    await this.redis
      .multi()
      .set(`ecode:code:${id}`, this.hash(id, code), 'EX', ttlSeconds)
      .del(`ecode:attempts:${id}`)
      .exec();

    const greeting = firstName ? `Hello ${firstName},` : 'Hello,';
    const roleLabel = role.toLowerCase();
    await this.email.send({
      to: emailAddress,
      subject: `You're invited to Hajjly (${roleLabel}) — set your password`,
      text: `${greeting}\n\nAn administrator has invited you to Hajjly as a ${roleLabel}.\n\nTo activate your account:\n1. Visit ${this.config.WEB_ORIGIN}/auth and choose "Forgot password?"\n2. Enter your email (${emailAddress}). Your 6-digit setup code is ${code}.\n3. Choose a strong password, then sign in and enrol your authenticator app.\n\nThis code expires in 24 hours. If it expires, you can request a new one on the sign-in page.`,
      html: renderHajjlyEmail({
        eyebrow: 'Team Invitation',
        title: `You're invited to Hajjly`,
        paragraphs: [
          greeting,
          `An administrator has invited you to join Hajjly as a ${roleLabel}. Use the setup code below on the sign-in page ("Forgot password?") to choose your password, then enrol your authenticator app on first sign-in.`,
        ],
        code: { value: code, expiresLabel: 'Valid for 24 hours · One-time use' },
        details: [
          { label: 'Account email', value: emailAddress },
          { label: 'Assigned role', value: role },
        ],
        cta: { label: 'Set up your account', url: `${this.config.WEB_ORIGIN}/auth` },
        footnote: 'If this setup code expires, simply click "Forgot password?" on the sign-in page to request a fresh code.',
      }),
    });
  }

  /** Verifies and consumes the code. A code can be used once. */
  async verify(purpose: EmailCodePurpose, emailAddress: string, code: string): Promise<void> {
    const id = `${purpose}:${emailAddress}`;
    const stored = await this.redis.get(`ecode:code:${id}`);
    if (!stored) {
      throw new ApiError('OTP_EXPIRED', 'This code has expired. Request a new one.', HttpStatus.BAD_REQUEST);
    }

    const attempts = await this.redis.incr(`ecode:attempts:${id}`);
    if (attempts === 1) await this.redis.expire(`ecode:attempts:${id}`, CODE_POLICY.ttlSeconds);
    if (attempts > CODE_POLICY.maxAttempts) {
      await this.redis.del(`ecode:code:${id}`);
      throw new ApiError('OTP_TOO_MANY_ATTEMPTS', 'Too many wrong codes. Request a new one.', HttpStatus.TOO_MANY_REQUESTS);
    }

    const expected = Buffer.from(stored, 'hex');
    const actual = Buffer.from(this.hash(id, code), 'hex');
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      const remaining = CODE_POLICY.maxAttempts - attempts;
      if (remaining <= 0) await this.redis.del(`ecode:code:${id}`);
      throw new ApiError('OTP_INVALID', 'That code is not right.', HttpStatus.BAD_REQUEST, { attemptsRemaining: remaining });
    }

    const deleted = await this.redis.del(`ecode:code:${id}`);
    await this.redis.del(`ecode:attempts:${id}`);
    if (deleted !== 1) {
      throw new ApiError('OTP_EXPIRED', 'This code has already been used. Request a new one.', HttpStatus.BAD_REQUEST);
    }
  }

  private hash(id: string, code: string): string {
    return createHmac('sha256', this.config.OTP_PEPPER).update(`${id}:${code}`).digest('hex');
  }

  private async enforceHourlyCap(key: string, max: number): Promise<void> {
    const count = await this.redis.incr(key);
    if (count === 1) await this.redis.expire(key, 3600);
    if (count > max) {
      throw new ApiError('RATE_LIMITED', 'Too many codes requested. Please try again later.', HttpStatus.TOO_MANY_REQUESTS);
    }
  }
}
