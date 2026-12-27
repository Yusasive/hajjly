import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import Redis from 'ioredis';
import type { CodeRequestResult } from '@hajjly/shared';
import { EMAIL_PROVIDER, EmailProvider } from '../../../integrations/email/email.provider';
import { renderHajjlyEmail } from '../../../integrations/email/email-template';
import { APP_CONFIG, AppConfig } from '../../../platform/config/config';
import { ApiError } from '../../../platform/http/api-error';
import { REDIS } from '../../../platform/redis/redis.module';

/** 6 digits, 10-minute expiry, 5 attempts, resend after 60 seconds. */
export const CODE_POLICY = {
  ttlSeconds: 600,
  maxAttempts: 5,
  resendSeconds: 60,
  maxSendsPerEmailPerHour: 10,
  maxSendsPerIpPerHour: 30,
} as const;

const SIGN_IN = 'SIGN_IN';

@Injectable()
export class EmailCodeService {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(EMAIL_PROVIDER) private readonly email: EmailProvider,
  ) {}

  /**
   * Emails a code, to sign in or to move an account to this address. Answers the same whether
   * or not an account exists; `taken` sends the owner of an address in use a warning instead of a code.
   */
  async send(emailAddress: string, ip: string | undefined, change?: { purpose: string; taken: boolean }): Promise<CodeRequestResult> {
    const id = `${change?.purpose ?? SIGN_IN}:${emailAddress}`;

    const cooldownTtl = await this.redis.ttl(`ecode:cooldown:${id}`);
    if (cooldownTtl > 0) {
      throw new ApiError('OTP_RESEND_TOO_SOON', `Please wait ${cooldownTtl} seconds before requesting another code.`, HttpStatus.TOO_MANY_REQUESTS, {
        retryAfterSeconds: cooldownTtl,
      });
    }
    await this.enforceHourlyCap(`ecode:sends:id:${id}`, CODE_POLICY.maxSendsPerEmailPerHour);
    if (ip) await this.enforceHourlyCap(`ecode:sends:ip:${ip}`, CODE_POLICY.maxSendsPerIpPerHour);

    if (change) await this.enforceHourlyCap(`ecode:sends:for:${change.purpose}`, CODE_POLICY.maxSendsPerEmailPerHour);

    if (change?.taken) {
      await this.redis.set(`ecode:cooldown:${id}`, '1', 'EX', CODE_POLICY.resendSeconds);
      await this.sendTaken(emailAddress);
      return { resendAfterSeconds: CODE_POLICY.resendSeconds, expiresInSeconds: CODE_POLICY.ttlSeconds };
    }

    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    await this.redis
      .multi()
      .set(`ecode:code:${id}`, this.hash(id, code), 'EX', CODE_POLICY.ttlSeconds)
      .del(`ecode:attempts:${id}`)
      .set(`ecode:cooldown:${id}`, '1', 'EX', CODE_POLICY.resendSeconds)
      .exec();

    await this.email.send({
      to: emailAddress,
      subject: change ? `Your Hajjly code: ${code}` : `Your Hajjly sign-in code: ${code}`,
      text: `Your Hajjly ${change ? 'code' : 'sign-in code'} is ${code}. ${change ? 'It lets you use this email address for your account. ' : ''}It expires in 10 minutes. Do not share it with anyone. If you did not ask for this, you can ignore this email.`,
      html: renderHajjlyEmail({
        origin: this.config.WEB_ORIGIN,
        title: 'Here’s your code',
        paragraphs: [`Type this into Hajjly to ${change ? 'use this email address from now on' : 'sign in'}. It works once, and for the next 10 minutes.`],
        code,
        after: [
          { text: 'Keep it to yourself. Nobody from Hajjly will ever ask you for this code, by phone, WhatsApp or email.', strong: ['Keep it to yourself.'] },
          change ? 'Wasn’t you? You can ignore this email. Nothing changes without the code.' : 'Didn’t try to sign in? You can ignore this email. Nobody can get into your account without the code.',
        ],
        reason: change ? 'You’re getting this because someone wants to use this address for their Hajjly account.' : 'You’re getting this because someone used this address to sign in to Hajjly.',
      }),
    });

    return { resendAfterSeconds: CODE_POLICY.resendSeconds, expiresInSeconds: CODE_POLICY.ttlSeconds };
  }

  /** Verifies and consumes the code. A code can be used once. */
  async verify(emailAddress: string, code: string, purpose = SIGN_IN): Promise<void> {
    await this.check(emailAddress, code, purpose);
    await this.consume(emailAddress, purpose);
  }

  /** Uses up a code that check() accepted. Only one caller can. */
  async consume(emailAddress: string, purpose = SIGN_IN): Promise<void> {
    const id = `${purpose}:${emailAddress}`;
    const deleted = await this.redis.del(`ecode:code:${id}`);
    await this.redis.del(`ecode:attempts:${id}`);
    if (deleted !== 1) {
      throw new ApiError('OTP_EXPIRED', 'This code has already been used. Request a new one.', HttpStatus.BAD_REQUEST);
    }
  }

  /** Is this the right code? Every try counts, and the code stays usable. */
  async check(emailAddress: string, code: string, purpose = SIGN_IN): Promise<void> {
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
  }

  private async sendTaken(to: string): Promise<void> {
    await this.email.send({
      to,
      subject: 'This address already has a Hajjly account',
      text: 'Someone tried to move their Hajjly account to this address, but it already has an account of its own. Nothing has changed. If it was you, sign in with this address, or choose another one.',
      html: renderHajjlyEmail({
        origin: this.config.WEB_ORIGIN,
        title: 'This address already has an account',
        paragraphs: ['Someone tried to move their Hajjly account to this address, but it already has an account of its own. Nothing has changed.'],
        after: ['If it was you, sign in with this address, or choose another one.'],
        reason: 'You’re getting this because someone wants to use this address for their Hajjly account.',
      }),
    });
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
