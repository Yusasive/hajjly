import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { CodeRequestResult, MeResponse } from '@hajjly/shared';
import { EMAIL_PROVIDER, EmailProvider } from '../../../integrations/email/email.provider';
import { renderHajjlyEmail } from '../../../integrations/email/email-template';
import { AuditService } from '../../../platform/audit/audit.service';
import { APP_CONFIG, AppConfig } from '../../../platform/config/config';
import { ApiError } from '../../../platform/http/api-error';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { EmailCodeService } from '../auth/email-code.service';
import { MfaService } from '../auth/mfa.service';
import { SessionService } from '../auth/session.service';
import { UsersService } from './users.service';

/**
 * A traveller moves their account to another email address. The new address proves itself with a
 * code, the old one is told, and every other device is signed out.
 */
@Injectable()
export class EmailChangeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly codes: EmailCodeService,
    private readonly mfa: MfaService,
    private readonly sessions: SessionService,
    private readonly users: UsersService,
    private readonly audit: AuditService,
    @Inject(EMAIL_PROVIDER) private readonly email: EmailProvider,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Never says whether the address already has an account: only its owner hears that, by email. */
  async start(userId: string, email: string, ip: string | undefined): Promise<CodeRequestResult> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.email === email) throw new ApiError('VALIDATION_FAILED', 'That’s the address you use now.', HttpStatus.BAD_REQUEST, { fields: { email: ['That’s the address you use now.'] } });
    const taken = !!(await this.prisma.user.findUnique({ where: { email }, select: { id: true } }));
    return this.codes.send(email, ip, { purpose: `CHANGE_EMAIL:${userId}`, taken });
  }

  async confirm(userId: string, sessionId: string, input: { email: string; code: string; twoStepCode?: string }): Promise<MeResponse> {
    await this.codes.check(input.email, input.code, `CHANGE_EMAIL:${userId}`);
    await this.mfa.assertStepUp(userId, input.twoStepCode);
    await this.codes.consume(input.email, `CHANGE_EMAIL:${userId}`);
    const old = (await this.prisma.user.findUniqueOrThrow({ where: { id: userId } })).email;
    try {
      await this.prisma.$transaction(
        async (tx) => {
          await tx.user.update({ where: { id: userId }, data: { email: input.email, emailVerified: true, googleSub: null } });
          await this.audit.record(tx, { action: 'EMAIL_CHANGED', entityType: 'User', entityId: userId });
          // Last, inside the transaction: the address never changes without the old one being told.
          if (old) await this.tellOldAddress(old);
        },
        { timeout: 20_000 },
      );
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ApiError('CONFLICT', 'That address can’t be used. Try another one.', HttpStatus.CONFLICT);
      throw err;
    }
    await this.sessions.revokeOtherFamilies(userId, sessionId, 'SESSION_REVOKED_BY_USER');
    return this.users.getMe(userId);
  }

  private async tellOldAddress(to: string): Promise<void> {
    await this.email.send({
      to,
      subject: 'Your Hajjly email address has changed',
      text: 'The email address on your Hajjly account has just been changed. Sign-in codes, reminders and receipts now go to the new address. If you did not do this, reply to this email straight away.',
      html: renderHajjlyEmail({
        origin: this.config.WEB_ORIGIN,
        title: 'Your email address has changed',
        paragraphs: ['The email address on your Hajjly account has just been changed. Sign-in codes, reminders and receipts now go to the new one.'],
        cta: { label: 'Open Hajjly', url: this.config.WEB_ORIGIN },
        after: [{ text: 'Wasn’t you? Reply to this email straight away, and we’ll look into it.', strong: ['Wasn’t you?'] }],
        reason: 'You’re getting this because this address was used to sign in to Hajjly.',
      }),
    });
  }
}
